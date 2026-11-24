import { readOnlyError, suspendedError } from "../../lib/read-only";
import type { Caller } from "./shared";
import { tenantValues } from "./settings-read";

/*
 * ACA-1100 (CN-21c): may staff raise a one-off invoice while the academy is paused?
 * Setting `commerce.invoices.raiseWhilePaused` (tenant scope, default false, `settings.tenant.edit`;
 * the Settings Service keeps every change in its history and audit). Off, the answer is today's:
 * a read-only academy raises nothing new (`academy_read_only`) and a suspended one is refused
 * (`academy_suspended`). On, a READ-ONLY academy (trial lapsed, closing, unpaid past the threshold)
 * may raise invoices by hand; a SUSPENDED academy (a platform operator's decision) never may,
 * whatever the setting.
 *
 * The endpoint carries `read-only-exempt` so the guard lets the call reach this check. The pause
 * is read from the same AuthData fields the guard used (`tenantReadOnly`, `tenantStatus`), so with
 * the setting off nothing changes. Only a read-only academy reads the setting.
 */
export const RAISE_WHILE_PAUSED_KEY = "commerce.invoices.raiseWhilePaused";

/** Pure rule: the refusal for a staff invoice, or null when it may be raised. */
export function raiseRefusal(s: {
  suspended: boolean;
  readOnly: boolean;
  /** The academy's `commerce.invoices.raiseWhilePaused`. */
  allowedWhilePaused: boolean;
}): Error | null {
  if (s.suspended) return suspendedError();
  if (s.readOnly && !s.allowedWhilePaused) return readOnlyError();
  return null;
}

/** Throws the refusal, if any, for a staff invoice by this caller's academy. */
export async function assertMayRaiseInvoice(
  a: Pick<Caller, "tenantID" | "tenantStatus" | "tenantReadOnly">,
): Promise<void> {
  const suspended = a.tenantStatus === "suspended";
  const readOnly = a.tenantReadOnly === true;
  const allowedWhilePaused =
    readOnly && !suspended
      ? (await tenantValues(a.tenantID)).get(RAISE_WHILE_PAUSED_KEY) === true
      : false;
  const refusal = raiseRefusal({ suspended, readOnly, allowedWhilePaused });
  if (refusal) throw refusal;
}
