import { billingPausedBy } from "../../../../../../lib/billing-pause";
import { refusedForReadKey } from "../../../../../../lib/read-only";
import { holds, type Caller } from "../services/shared";

/*
 * The server's answers the console's invoice rows carry (backlog CN-21, ACA-673), so no screen
 * works them out from a role: is new billing paused at this academy, and may this caller decide on
 * this invoice. Both read only the session (AuthData) and the invoice's own scope; nothing comes
 * from client input.
 */

/**
 * New billing is paused at the caller's academy (owner decisions 2026-11-14, D6): it is read-only
 * (trial lapsed, closing, or unpaid past the threshold, which the auth handler folds into
 * `tenantReadOnly` for staff) or a platform operator suspended it. While paused no reminder,
 * void or credit goes out (the read-only guard refuses those writes), and a one-off invoice is
 * raised only under `commerce.invoices.raiseWhilePaused` (CN-21c). Money coming in is never paused.
 */
export function billingPausedFor(a: Pick<Caller, "tenantReadOnly" | "tenantStatus">): boolean {
  return billingPausedBy({
    readOnly: a.tenantReadOnly === true,
    suspended: a.tenantStatus === "suspended",
  });
}

/**
 * May this caller decide on this invoice: void it, credit its balance or send a reminder? The
 * same gate those writes use (`finance.manage` at the invoice's scope), and false whenever the
 * central guards would refuse the write anyway: billing paused, an API key that only reads, or a
 * system job reading as the member. The desk (`payments.record_desk`) records a payment but never
 * decides. Each action keeps its own status rule (a paid invoice cannot be voided).
 */
export function canDecideInvoice(a: Caller, scopePath: string): boolean {
  if (billingPausedFor(a)) return false;
  if (a.readOnly === true) return false;
  if (refusedForReadKey({ method: "POST", access: a.apiKeyAccess })) return false;
  return holds(a, "finance.manage", scopePath);
}
