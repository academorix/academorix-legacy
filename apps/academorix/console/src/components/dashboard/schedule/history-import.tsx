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

import {
  ImportRoute,
  type ImportResult,
  type ImportSpec,
} from "@/components/platform/import-route";
import { checkHead } from "@/components/platform/import-route-model";

import { historyCheckRow } from "./history-import-model";

/*
 * /schedule/calendar/import-sessions and /import-attendance (backlog J2) — a migrating academy's
 * past sessions, then the attendance marks of those sessions, through the shared ImportDrawer.
 * Validate is the server dry run (per-row errors); Confirm writes every row or nothing. The
 * import is silent: nobody is notified, no unit is used, and the history appears in the
 * attendance reports. Owners and admins only — the server answers every call; the entry buttons
 * are only hidden for everyone else.
 */

const SESSIONS: ImportSpec<ImportResult<typeof useImportSessionHistory>> = {
  base: "console.schedule.history.sessions",
  willSkip: "console.schedule.history.willSkip",
  allOrNothing: true,
  stepInUrl: true,
  columns: SESSION_HISTORY_COLUMNS,
  required: REQUIRED_SESSION_HISTORY_COLUMNS,
  maxRows: MAX_SESSION_HISTORY_ROWS,
  template: { filename: "session-history-template", csv: SESSION_HISTORY_TEMPLATE_CSV },
  check: (r, t) => ({
    ...checkHead(r),
    rows: r.rows.map((row) =>
      historyCheckRow("sessions", row, t("console.schedule.history.exists")),
    ),
  }),
  commit: (r) => ({ created: r.created.length, skipped: r.existing }),
};

const ATTENDANCE: ImportSpec<ImportResult<typeof useImportAttendanceHistory>> = {
  base: "console.schedule.history.attendance",
  willSkip: "console.schedule.history.willSkip",
  allOrNothing: true,
  stepInUrl: true,
  columns: ATTENDANCE_HISTORY_COLUMNS,
  required: REQUIRED_ATTENDANCE_HISTORY_COLUMNS,
  maxRows: MAX_ATTENDANCE_HISTORY_ROWS,
  template: { filename: "attendance-history-template", csv: ATTENDANCE_HISTORY_TEMPLATE_CSV },
  check: (r, t) => ({
    ...checkHead(r),
    rows: r.rows.map((row) =>
      historyCheckRow("attendance", row, t("console.schedule.history.exists")),
    ),
  }),
  commit: (r) => ({ created: r.written, skipped: r.existing }),
};

export function ImportSessionHistoryRoute() {
  const { mutateAsync } = useImportSessionHistory();
  return <ImportRoute spec={SESSIONS} write={mutateAsync} />;
}

/*
 * /schedule/calendar/import-matches (Oryx import, MS-1d) — the results of a migrating academy's
 * past matches, one row per match with the final score. They are filed in an "Imported matches"
 * competition, so no live table changes; nobody is notified.
 */
const PAST_MATCHES: ImportSpec<ImportResult<typeof useImportPastMatches>> = {
  base: "console.schedule.pastMatches",
  willSkip: "console.schedule.history.willSkip",
  allOrNothing: true,
  columns: PAST_MATCH_COLUMNS,
  required: REQUIRED_PAST_MATCH_COLUMNS,
  maxRows: MAX_PAST_MATCH_ROWS,
  template: { filename: "past-matches-template", csv: PAST_MATCH_TEMPLATE_CSV },
  check: (r, t) => ({
    ...checkHead(r),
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
  }),
  commit: (r) => ({ created: r.created.length, skipped: r.existing }),
};

export function ImportPastMatchesRoute() {
  const { mutateAsync } = useImportPastMatches();
  return <ImportRoute spec={PAST_MATCHES} write={mutateAsync} />;
}

export function ImportAttendanceHistoryRoute() {
  const { mutateAsync } = useImportAttendanceHistory();
  return <ImportRoute spec={ATTENDANCE} write={mutateAsync} />;
}
