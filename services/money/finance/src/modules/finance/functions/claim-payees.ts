import { isWithin } from "@academorix/domain";
import { iam } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { can } from "../../../../../../lib/authz";
import { coded } from "../../../../../../lib/errors";

/*
 * MS-3 (ACA-814): who may name a payee on an expense claim when the setting
 * `finance.expenses.vendorClaimsNeedView` is on (Ops sets the platform default, an academy may
 * override it; off by default, which keeps the earlier behaviour).
 *
 * On:
 * - naming a vendor needs `expenses.view` on the claim's branch (a plain submitter files their own
 *   reimbursement only);
 * - a caller whose `expenses.view` stops below the academy root (a branch manager) names only staff
 *   who hold an active role grant at or under one of the nodes where the caller holds
 *   `expenses.view`. A staff member with no sign-in holds no grant, so only an academy-wide holder
 *   can name them.
 *
 * The rule is the server's: grants come from AuthData and iam, never from the request. Off, the
 * F42 rule alone applies (a submitter without `expenses.view` claims for themselves only).
 */

export type ClaimPayee = { kind: "vendor" } | { kind: "staff"; userId: string | null };

/** The outermost nodes where the caller holds `expenses.view` (from AuthData only). */
export function expenseViewPaths(a: AuthData): string[] {
  const held = [...new Set(a.grantedPaths)].filter((p) => can(a, "expenses.view", p));
  return held.filter((p) => !held.some((q) => q !== p && isWithin(p, q)));
}

/** The academy root: the first label of any granted path. */
const rootOf = (a: AuthData): string | null => a.grantedPaths[0]?.split(".")[0] ?? null;

/**
 * Refuse a payee the setting rules out. `branchPath` is the claim's cost centre, already checked
 * for `expenses.submit`. Throws `permission_denied`; returns when the payee may be named.
 */
export async function assertClaimPayeeAllowed(
  a: AuthData,
  branchPath: string,
  payee: ClaimPayee,
): Promise<void> {
  if (payee.kind === "vendor") {
    if (!can(a, "expenses.view", branchPath))
      throw coded.permissionDenied(
        "finance_vendor_claims_need_expenses_view",
        "Only people who can view expenses can bill a vendor",
      );
    return;
  }
  // A submitter without expenses.view is held to their own record by F42 (checked by the caller).
  if (!can(a, "expenses.view", branchPath)) return;
  const root = rootOf(a);
  if (root && can(a, "expenses.view", root)) return;
  const outside = () =>
    coded.permissionDenied(
      "finance_staff_outside_your_branches",
      "You can only file a claim for staff in your branches",
    );
  if (!payee.userId) throw outside();
  for (const scopePath of expenseViewPaths(a)) {
    const { holders } = await iam.pathHolders({ scopePath });
    if (holders.some((h) => h.userId === payee.userId)) return;
  }
  throw outside();
}
