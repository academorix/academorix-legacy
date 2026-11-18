/*
 * Totals over a list the server cut (lead verdict N1). Several money lists answer only their newest
 * rows (the admin invoice list and the open entitlement exceptions: 200). A count, a sum or an "all
 * clear" built on such a list covers those rows only, and says so with ListCutNote (list-cut.tsx),
 * the one part every such total uses. A list shorter than its cap is the whole answer.
 */

/** The page size of the admin invoice list (`GET /commerce/admin/invoices`). */
export const INVOICE_LIST_CAP = 200;

/** The page size of the open entitlement exceptions (`entitlements/exceptions.ts`). */
export const EXCEPTION_LIST_CAP = 200;

/** The cap when the list reached it (and so may have been cut), else null. */
export function listCut(rows: number, cap: number): number | null {
  return rows >= cap ? cap : null;
}
