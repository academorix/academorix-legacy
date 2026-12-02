import { consoleCan as iamConsoleCan } from "@academorix/iam";
import type { PermissionCheck } from "@academorix/tenancy";

/**
 * `useCan(permission, scope)` through iam: the console role granted on each path the caller
 * holds, checked at the scope (or anywhere for "All"). A UI mirror — the server decides. The rule
 * is `consoleCan` in `@academorix/iam` (ACA-2653 R2), so the product apps ask the same way.
 */
export const consoleCan: PermissionCheck = iamConsoleCan;
