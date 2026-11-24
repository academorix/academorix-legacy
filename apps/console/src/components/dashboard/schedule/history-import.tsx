import {
  useImportAttendanceHistory,
  useImportPastMatches,
  useImportSessionHistory,
} from "@academorix/api/react";
import {
  ATTENDANCE_HISTORY_COLUMNS,
  ATTENDANCE_HISTORY_TEMPLATE_CSV,
  MAX_ATTENDANCE_HISTORY_ROWS,
  MAX_PAST_MATCH_ROWS,
  MAX_SESSION_HISTORY_ROWS,
  PAST_MATCH_COLUMNS,
  PAST_MATCH_TEMPLATE_CSV,
  REQUIRED_ATTENDANCE_HISTORY_COLUMNS,
  REQUIRED_PAST_MATCH_COLUMNS,
  REQUIRED_SESSION_HISTORY_COLUMNS,
  SESSION_HISTORY_COLUMNS,
  SESSION_HISTORY_TEMPLATE_CSV,
} from "@academorix/domain";
import { useMemo } from "react";

import { ImportDrawer, type ImportCheck } from "@/components/platform/import-drawer";
import { useT } from "@/lib/i18n";

/*
 * /schedule/calendar/import-sessions and /import-attendance (backlog J2) — a migrating academy's
 * past sessions, then the attendance marks of those sessions, through the shared ImportDrawer.
 * Validate is the server dry run (per-row errors); Confirm writes every row or nothing. The
 * import is silent: nobody is notified, no unit is used, and the history appears in the
 * attendance reports. Owners and admins only — the server answers every call; the entry buttons
 * are only hidden for everyone else.
 */

type HistoryRows = readonly {
  line: number;
  raw: Readonly<Record<string, string>>;
  errors: readonly { field: string; message: string }[];
  exists: boolean;
}[];

export function ImportSessionHistoryRoute() {
  const t = useT();
  const { mutateAsync } = useImportSessionHistory();

  const fields = useMemo(
    () =>
      SESSION_HISTORY_COLUMNS.map((key) => ({
        key,
        label: t(`console.schedule.history.sessions.field.${key}`),
        required: REQUIRED_SESSION_HISTORY_COLUMNS.includes(key),
      })),
    [t],
  );
  const rowsOf = (rows: HistoryRows) =>
    rows.map((row) => ({
      line: row.line,
      label: row.raw.title ?? row.raw.external_id ?? "",
      detail: [row.raw.team, row.raw.start].filter(Boolean).join(" · ") || undefined,
      errors: row.errors,
      warnings: row.exists ? [t("console.schedule.history.exists")] : [],
    }));

  return (
    <ImportDrawer
      allOrNothing
      check={async (csv): Promise<ImportCheck> => {
        const r = await mutateAsync({ csv, dryRun: true });
        return {
          total: r.total,
          valid: r.valid,
          invalid: r.invalid,
          fileErrors: r.fileErrors,
          ignoredColumns: r.ignoredColumns,
          rows: rowsOf(r.rows),
        };
      }}
      commit={async (csv, idempotencyKey) => {
        const r = await mutateAsync({ csv, dryRun: false, idempotencyKey });
        return { created: r.created.length, skipped: r.existing };
      }}
      copy={{
        willCreate: (count) => t("console.schedule.history.sessions.willCreate", { count }),
        willSkip: (count) => t("console.schedule.history.willSkip", { count }),
        imported: (count) => t("console.schedule.history.sessions.imported", { count }),
        confirmNote: t("console.schedule.history.sessions.confirmNote"),
      }}
      description={t("console.schedule.history.sessions.description")}
      next={t("console.schedule.history.sessions.next")}
      fields={fields}
      maxRows={MAX_SESSION_HISTORY_ROWS}
      template={{ filename: "session-history-template", csv: SESSION_HISTORY_TEMPLATE_CSV }}
      title={t("console.schedule.history.sessions.title")}
    />
  );
}

/*
 * /schedule/calendar/import-matches (Oryx import, MS-1d) — the results of a migrating academy's
 * past matches, one row per match with the final score. They are filed in an "Imported matches"
 * competition, so no live table changes; nobody is notified.
 */
export function ImportPastMatchesRoute() {
  const t = useT();
  const { mutateAsync } = useImportPastMatches();

  const fields = useMemo(
    () =>
      PAST_MATCH_COLUMNS.map((key) => ({
        key,
        label: t(`console.schedule.pastMatches.field.${key}`),
        required: REQUIRED_PAST_MATCH_COLUMNS.includes(key),
      })),
    [t],
  );

  return (
    <ImportDrawer
      allOrNothing
      check={async (csv): Promise<ImportCheck> => {
        const r = await mutateAsync({ csv, dryRun: true });
        return {
          total: r.total,
          valid: r.valid,
          invalid: r.invalid,
          fileErrors: r.fileErrors,
          ignoredColumns: r.ignoredColumns,
          rows: r.rows.map((row) => ({
            line: row.line,
            label: [row.raw.team, row.raw.opponent].filter(Boolean).join(" vs "),
            detail:
              [row.raw.start, [row.raw.our_score, row.raw.their_score].filter(Boolean).join("-")]
                .filter(Boolean)
                .join(" · ") || undefined,
            errors: row.errors,
            warnings: row.exists ? [t("console.schedule.history.exists")] : [],
          })),
        };
      }}
      commit={async (csv, idempotencyKey) => {
        const r = await mutateAsync({ csv, dryRun: false, idempotencyKey });
        return { created: r.created.length, skipped: r.existing };
      }}
      copy={{
        willCreate: (count) => t("console.schedule.pastMatches.willCreate", { count }),
        willSkip: (count) => t("console.schedule.history.willSkip", { count }),
        imported: (count) => t("console.schedule.pastMatches.imported", { count }),
        confirmNote: t("console.schedule.pastMatches.confirmNote"),
      }}
      description={t("console.schedule.pastMatches.description")}
      next={t("console.schedule.pastMatches.next")}
      fields={fields}
      maxRows={MAX_PAST_MATCH_ROWS}
      template={{ filename: "past-matches-template", csv: PAST_MATCH_TEMPLATE_CSV }}
      title={t("console.schedule.pastMatches.title")}
    />
  );
}

export function ImportAttendanceHistoryRoute() {
  const t = useT();
  const { mutateAsync } = useImportAttendanceHistory();

  const fields = useMemo(
    () =>
      ATTENDANCE_HISTORY_COLUMNS.map((key) => ({
        key,
        label: t(`console.schedule.history.attendance.field.${key}`),
        required: REQUIRED_ATTENDANCE_HISTORY_COLUMNS.includes(key),
      })),
    [t],
  );

  return (
    <ImportDrawer
      allOrNothing
      check={async (csv): Promise<ImportCheck> => {
        const r = await mutateAsync({ csv, dryRun: true });
        return {
          total: r.total,
          valid: r.valid,
          invalid: r.invalid,
          fileErrors: r.fileErrors,
          ignoredColumns: r.ignoredColumns,
          rows: r.rows.map((row) => ({
            line: row.line,
            label: row.raw.athlete ?? "",
            detail: [row.raw.external_id, row.raw.status].filter(Boolean).join(" · ") || undefined,
            errors: row.errors,
            warnings: row.exists ? [t("console.schedule.history.exists")] : [],
          })),
        };
      }}
      commit={async (csv, idempotencyKey) => {
        const r = await mutateAsync({ csv, dryRun: false, idempotencyKey });
        return { created: r.written, skipped: r.existing };
      }}
      copy={{
        willCreate: (count) => t("console.schedule.history.attendance.willCreate", { count }),
        willSkip: (count) => t("console.schedule.history.willSkip", { count }),
        imported: (count) => t("console.schedule.history.attendance.imported", { count }),
        confirmNote: t("console.schedule.history.attendance.confirmNote"),
      }}
      description={t("console.schedule.history.attendance.description")}
      next={t("console.schedule.history.attendance.next")}
      fields={fields}
      maxRows={MAX_ATTENDANCE_HISTORY_ROWS}
      template={{ filename: "attendance-history-template", csv: ATTENDANCE_HISTORY_TEMPLATE_CSV }}
      title={t("console.schedule.history.attendance.title")}
    />
  );
}
