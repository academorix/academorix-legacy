/*
 * Reports & analytics hooks. Every read sits under "reports".
 *
 * Generated (F15): the catalogue, attendance analytics, term-review athletes, saved reports,
 * schedules, recipients and owner snapshot reads and the saved-report and schedule writes come
 * from `generated/hooks/reports.ts` (`pnpm gen:hooks`); the rest (the reads with positional
 * arguments, the dashboard analytics, the exports, `reportKeys`) moved unchanged to
 * `custom/reports.tsx`. This file keeps the names screens import.
 */

export {
  useAttendanceAnalytics,
  useOwnerSnapshot,
  useRemoveSavedReportMutation as useRemoveSavedReport,
  useReportCatalog,
  useReportRecipients,
  useReportSchedules,
  useSaveReportMutation as useSaveReport,
  useSaveReportScheduleMutation as useSaveReportSchedule,
  useSavedReports,
  useTermReviewAthletes,
} from "../generated/hooks/reports";
export * from "./custom/reports";
