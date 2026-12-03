/**
 * @file export-guard-flag.function.ts
 * @description Purpose: reads the ACA-3228 platform flag `reports.exportGuard` and shapes the
 * 10,000-row refusal. On (development and staging; OFF in production until the adversarial verify):
 * an export whose rows name people needs a reason and a fresh passkey or app code, and a run or
 * export past `REPORT_ROW_LIMIT` rows stops. Off: today's export. A read that fails applies the
 * guard (fail closed). Boundary: platform-wide (no academy or member switches it); never logs a value.
 * Runtime: Encore service (reports); the call is made in this file because Encore attributes a
 * `~encore/clients` call to the service whose file makes it.
 * Governing contract: Linear ACA-3228; `@academorix/domain` reports/export-guard.ts;
 * packages/academorix/api/src/core/flags.ts.
 */
import { REPORT_EXPORT_GUARD_FLAG, REPORT_ROW_LIMIT } from "@academorix/domain";
import { config } from "~encore/clients";

import { coded } from "#lib/errors";

/** Whether the export guard applies now (true when the flag can't be read). */
export async function exportGuardOn(): Promise<boolean> {
  try {
    return (await config.platformCapabilityFlag({ key: REPORT_EXPORT_GUARD_FLAG })).on;
  } catch {
    return true;
  }
}

/**
 * The refusal of a run or export past the stop: `failed_precondition`, code `reports_too_many_rows`,
 * with the row count and the limit in the details so the console can say "This would be 18,400 rows".
 */
export function tooManyRows(rows: number) {
  const e = coded.failedPrecondition(
    "reports_too_many_rows",
    `This would be ${rows} rows. A report shows up to ${REPORT_ROW_LIMIT} rows: narrow the period, pick a branch or a team, or group by team.`,
  );
  return e.withDetails({ ...e.details, rows, limit: REPORT_ROW_LIMIT });
}
