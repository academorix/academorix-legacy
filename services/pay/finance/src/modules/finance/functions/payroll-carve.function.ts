import { warn } from "encore.dev/log";
import { config } from "~encore/clients";

import { PAYROLL_CARVE_FLAG } from "#lib/carve-flags";

/*
 * Payroll's carve to services/workforce/payroll (ACA-2800), finance's side.
 * `carve.payroll.enabled` is a global capability flag, off everywhere (production included): off →
 * finance serves pay profiles, pay runs and the staff file's pay from its own tables, exactly as
 * before; on → finance's public `/finance/pay-profiles`, `/finance/payroll/preview` and
 * `/finance/pay-runs*` endpoints forward to the payroll service for one release, each use logged as
 * deprecated so the last caller can be found before the old paths go.
 */

/** Whether payroll runs in the payroll service. A flag that can't be read counts as off. */
export async function payrollCarved(): Promise<boolean> {
  try {
    return (await config.platformCapabilityFlag({ key: PAYROLL_CARVE_FLAG })).on;
  } catch {
    return false;
  }
}

/** Old finance name → new payroll name, for the deprecation log. */
export interface PayrollAlias {
  alias:
    | "finance.payProfiles"
    | "finance.savePayProfile"
    | "finance.payrollPreview"
    | "finance.payRuns"
    | "finance.payRun"
    | "finance.preparePayRun"
    | "finance.adjustPayRun"
    | "finance.approvePayRun"
    | "finance.exportPayRun"
    | "finance.markPayRunPaid";
  target:
    | "payroll.payProfiles"
    | "payroll.savePayProfile"
    | "payroll.payrollPreview"
    | "payroll.payRuns"
    | "payroll.payRun"
    | "payroll.preparePayRun"
    | "payroll.adjustPayRun"
    | "payroll.approvePayRun"
    | "payroll.payRunExportState"
    | "payroll.markPayRunPaid";
}

/** One use of an old name while the carve is on (names only; never a tenant's data). */
export function logDeprecatedAlias(a: PayrollAlias): void {
  warn("deprecated endpoint alias used (ACA-2800); call the new name", {
    alias: a.alias,
    target: a.target,
    removal: "the release after carve.payroll.enabled is on in production",
  });
}
