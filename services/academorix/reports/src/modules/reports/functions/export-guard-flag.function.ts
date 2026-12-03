/**
 * @file export-guard-flag.function.ts
 * @description Purpose: reads the ACA-3228 platform flag `reports.exportGuard` and shapes the
 * 10,000-row refusal. On by default in every environment, production included (an access gate,
 * ACA-4005: no stored row means guarded; a stored global OFF is the only kill switch):
 * an export whose rows name people needs a reason and a fresh passkey or app code, and a run or
 * export past `REPORT_ROW_LIMIT` rows stops. Scheduled reports follow the same rule: a schedule of
 * a report that names people never attaches its CSV (the email carries a sign-in link only), and a
 * digest past the stop attaches none either. Off: today's export. Fail closed (`exportGuardFrom`):
 * only an OFF the flag store itself answers turns the guard off; an unreadable store (catalogue
 * defaults only) or a failed call applies it. Boundary: platform-wide (no academy or member switches it); never logs a value.
 * Runtime: Encore service (reports); the call is made in this file because Encore attributes a
 * `~encore/clients` call to the service whose file makes it.
 * Governing contract: Linear ACA-3228; `@academorix/domain` reports/export-guard.ts;
 * packages/academorix/api/src/core/flags.ts.
 */
import {
  exportGuardFrom,
  isReportKey,
  overReportRowLimit,
  REPORT_EXPORT_GUARD_FLAG,
  REPORT_ROW_LIMIT,
  reportNamesPeople,
} from "@academorix/domain";
import { config } from "~encore/clients";

import { coded } from "#lib/errors";

/**
 * Whether the export guard applies now. Fail closed: only a stored OFF turns it off; when the flag
 * store can't be read (`source: "defaults"`) or the call fails, the guard applies.
 */
export async function exportGuardOn(): Promise<boolean> {
  try {
    return exportGuardFrom(await config.platformCapabilityFlag({ key: REPORT_EXPORT_GUARD_FLAG }));
  } catch {
    return exportGuardFrom("unreadable");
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

/**
 * A report shows at most `REPORT_ROW_LIMIT` rows. Past it the run refuses with the count, so the
 * console says "narrow the filters" instead of a cut table. The flag is read only for a run past
 * the stop.
 */
export async function stopPastRowLimit(rows: number): Promise<void> {
  if (overReportRowLimit(rows) && (await exportGuardOn())) throw tooManyRows(rows);
}

/**
 * Whether a saved report's rows name people. Its key is stored text: one this build doesn't know
 * counts as naming people (fail closed).
 */
export function savedReportNamesPeople(rep: {
  reportKey: string;
  groupBy?: string | null;
}): boolean {
  return !isReportKey(rep.reportKey) || reportNamesPeople(rep.reportKey, rep.groupBy);
}

/**
 * Refuses a schedule that would email the CSV of a report naming people (`attachCsv`): the
 * scheduled email carries a sign-in link to it, and the file comes only through the export, with its
 * reason, passkey and audit line. Flag off: today's schedules.
 */
export async function refuseCsvScheduleNamingPeople(
  attachCsv: boolean,
  rep: { reportKey: string; groupBy?: string | null },
): Promise<void> {
  if (!attachCsv || !savedReportNamesPeople(rep)) return;
  if (await exportGuardOn())
    throw coded.invalidArgument(
      "reports_schedule_csv_names_people",
      "This report names people, so its scheduled email carries a link to it, never the file. Export it from the report when you need the file.",
    );
}

/**
 * Whether a digest may attach its CSV: never for a report naming people (a schedule saved before
 * the guard stops too) and never past the 10,000-row stop, while the flag is on. The flag is read
 * only when one of the two applies.
 */
export async function digestMayAttachCsv(
  rep: { reportKey: string; groupBy?: string | null },
  rows: number,
): Promise<boolean> {
  if (!savedReportNamesPeople(rep) && !overReportRowLimit(rows)) return true;
  return !(await exportGuardOn());
}
