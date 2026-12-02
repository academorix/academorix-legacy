import { config } from "~encore/clients";

import { PAYROLL_CARVE_FLAG } from "#lib/carve-flags";

/**
 * Whether payroll runs here (`carve.payroll.enabled`, ACA-2800): a global capability flag, off
 * everywhere by default. A flag that can't be read counts as off, so a config outage never sends
 * an academy's pay runs to a database that doesn't hold them yet.
 */
export async function payrollCarved(): Promise<boolean> {
  try {
    return (await config.platformCapabilityFlag({ key: PAYROLL_CARVE_FLAG })).on;
  } catch {
    return false;
  }
}
