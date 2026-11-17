import { consoleRolesWith } from "@academorix/iam";

/*
 * The runtime half of the reports contract part. `reports.ts` is generated (from
 * tools/scripts/data/contract-parts/reports.json) and re-exports this file, so every name is
 * still imported from "./reports".
 */

/** Console roles that open Reports & exports. Derived from @academorix/iam. */
export const REPORT_ROLES = consoleRolesWith("reports.view");
/** Console roles that see revenue and arrears. */
export const FINANCE_REPORT_ROLES = consoleRolesWith("reports.finance");
