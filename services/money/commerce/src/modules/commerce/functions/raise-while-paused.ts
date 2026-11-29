import { settings, tenancy } from "~encore/clients";

import { readOnlyError, suspendedError } from "../../../../../../lib/read-only";
import type { Caller } from "../services/shared";

/*
 * ACA-1100 (CN-21c): may staff raise a one-off invoice while the academy is paused?
 * Setting `commerce.invoices.raiseWhilePaused` (tenant scope, default false, `settings.tenant.edit`;
 * the Settings Service keeps every change in its history and audit). Off, the answer is today's:
 * a read-only academy raises nothing new (`academy_read_only`) and a suspended one is refused
 * (`academy_suspended`). On, a READ-ONLY academy (trial lapsed, closing, unpaid past the threshold)
 * may raise invoices by hand; a SUSPENDED academy (a platform operator's decision) never may,
 * whatever the setting, and neither may one being erased (`erasing`, `erased`: tenancy folds them
 * into read-only, so AuthData cannot tell them from a closing academy).
 *
 * The endpoint carries `read-only-exempt` so the guard lets the call reach this check. The pause
 * is read from the same AuthData fields the guard used (`tenantReadOnly`, `tenantStatus`), so with
 * the setting off nothing changes. Only a read-only academy reads the setting, and it reads it
 * straight from the Settings Service (a money switch is never served from the cache); the
 * academy's status is read through tenancy's internal summary only when the setting is on. Either
 * read failing is a refusal, never a guess.
 */
export const RAISE_WHILE_PAUSED_KEY = "commerce.invoices.raiseWhilePaused";

/** The academy's life-cycle statuses in which it is being erased (tenant-erasure policy). */
const ERASURE_STATUSES: readonly string[] = ["erasing", "erased"];

/** Pure rule: the refusal for a staff invoice, or null when it may be raised. */
export function raiseRefusal(s: {
  suspended: boolean;
  readOnly: boolean;
  /** The academy's `commerce.invoices.raiseWhilePaused`. */
  allowedWhilePaused: boolean;
  /** The academy is erasing or erased (or its status could not be read). */
  beingErased: boolean;
}): Error | null {
  if (s.suspended) return suspendedError();
  if (s.readOnly && (!s.allowedWhilePaused || s.beingErased)) return readOnlyError();
  return null;
}

/** The setting, read straight from the Settings Service; unreadable = off. */
async function allowedWhilePaused(tenantId: string): Promise<boolean> {
  try {
    const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "commerce." });
    return entries.find((e) => e.key === RAISE_WHILE_PAUSED_KEY)?.value === true;
  } catch {
    return false;
  }
}

/** Is the academy erasing or erased? Unreadable or unknown = yes (fail closed). */
async function beingErased(tenantId: string): Promise<boolean> {
  try {
    const status = (await tenancy.tenantSummaries({ ids: [tenantId] })).tenants[0]?.status;
    return status === undefined || ERASURE_STATUSES.includes(status);
  } catch {
    return true;
  }
}

/** Throws the refusal, if any, for a staff invoice by this caller's academy. */
export async function assertMayRaiseInvoice(
  a: Pick<Caller, "tenantID" | "tenantStatus" | "tenantReadOnly">,
): Promise<void> {
  const suspended = a.tenantStatus === "suspended";
  const readOnly = a.tenantReadOnly === true;
  const allowed = readOnly && !suspended ? await allowedWhilePaused(a.tenantID) : false;
  const erased = allowed ? await beingErased(a.tenantID) : false;
  const refusal = raiseRefusal({
    suspended,
    readOnly,
    allowedWhilePaused: allowed,
    beingErased: erased,
  });
  if (refusal) throw refusal;
}
