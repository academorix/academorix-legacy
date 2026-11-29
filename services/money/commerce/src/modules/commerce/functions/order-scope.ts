import type { AcademorixPermission } from "@academorix/iam";

import { coded } from "../../../../../../lib/errors";
import { holds, type Caller } from "../services/shared";

/*
 * F-03 follow-up (readers of ACA-2204): a return marked "refunded" and a case outcome "refund" create
 * a refund at once, so they act on an order's money. The permission that allows them
 * (`returns.manage`, `cases.manage`) is held anywhere in the caller's grants, so it is checked at the
 * order's own scope path instead: where the caller does not hold it, the order answers `not_found`
 * (the same answer as an unknown id, no existence leak). Not `grantedPaths`, which counts every grant
 * (a guardian's tenant-wide grant, another branch's coach grant) and is not a staff scope.
 */

/** Throws `not_found` for an order at a scope where the caller does not hold `perm`. */
export function requireOrderScope(
  a: Caller,
  order: { scopePath: string },
  perm: AcademorixPermission,
): void {
  if (!holds(a, perm, order.scopePath))
    throw coded.notFound("commerce_order_not_found", "order not found");
}
