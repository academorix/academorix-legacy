import type {
  Id,
  ReportExportReason,
  ReportFilters,
  ReportScheduleId,
  TermReviewFormat,
} from "@academorix/domain";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { AnalyticsQuery } from "../insights/analytics";
import type {
  AttendanceAnalyticsQuery,
  ExportReportInput,
  RunReportInput,
  TermReviewQuery,
} from "../insights/reports";
import { newIdempotencyKey } from "../idempotency";
import { useApi } from "./api-context";
import { useFollowJobs } from "./notifications";

import { endpointKeys } from "../generated/query-keys";

/*
 * Reports & analytics hooks. Every read sits under "reports"; the figures are derived at
 * read time, so a write anywhere else (a register, a payment) shows up on the next fetch.
 * Reports keep the previous result while filters change, so charts don't flash empty.
 *
 * Generated (ACA-183): 13 reads and the 3 saved-report writes come from `generated/hooks/reports.ts`
 * (`pnpm gen:hooks`; resource "reports" in services/endpoints.json, the "reports" domain of
 * hooks.config.json). Each read is keyed ["reports", <name>, params]; a write refreshes "reports"
 * and the audit log. This file keeps the names and arguments screens import.
 *
 * Stays here, with its reason:
 *   - `useAthleteAttendance`, `useTermReview`, `useReportDigestPreview`: the client method takes an
 *     id and a query as two arguments, which one generated params object cannot call.
 *   - `useReport`: a POST read (the report definition is the body), which the registry counts as a
 *     write; it keeps the previous result while filters change.
 *   - `useDevelopmentStats`: its endpoint is the goals domain's (`development.teamGoals`).
 *   - `useExportTermReview`: an audited export taken on a press, which answers the file (or the
 *     review to print) at once. `useExportReport` is the generated write; the report export is a
 *     background job, so it also follows the job in the notification centre.
 *   - `useRecordReportPrint` (ACA-3228): records a Print / save as PDF before the console opens the
 *     print window; it answers at once and refreshes the audit log (the export history).
 */

export const reportKeys = {
  /** Every reports read: invalidated after a money write (ACA-1917, reports-refresh.ts). */
  all: () => ["reports"] as const,
  catalog: () => endpointKeys.reports.reportCatalog(),
  attendance: (q: AttendanceAnalyticsQuery) => endpointKeys.reports.attendanceAnalytics(q),
  athlete: (id: string, q: ReportFilters) => ["reports", "athlete", id, q] as const,
  run: (q: RunReportInput) => ["reports", "run", q] as const,
  termReviewAthletes: () => endpointKeys.reports.termReviewAthletes(),
  termReview: (id: string, q: TermReviewQuery) => ["reports", "term-review", id, q] as const,
  saved: () => endpointKeys.reports.savedReports(),
  schedules: () => endpointKeys.reports.reportSchedules(),
  recipients: () => endpointKeys.reports.reportRecipients(),
  /** Under `saved`, so a saved-report write refreshes the count too. */
  savedSummary: () => ["reports", "saved", "summary"] as const,
  digest: (id: string, userId?: string) => ["reports", "digest", id, userId ?? "first"] as const,
  snapshot: () => endpointKeys.reports.ownerSnapshot(),
  analytics: (kind: string, q?: AnalyticsQuery) =>
    ["reports", "analytics", kind, q?.branchScopeId ?? null, q?.teamId ?? null] as const,
};

import { useExportReportMutation } from "../generated/hooks/reports";

export {
  useAnalyticsOverview,
  useAttendanceAnalytics,
  useAttendanceStats,
  useEngagementStats,
  useEnrollmentStats,
  useFinanceStats,
  useFrontDeskToday,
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

export const useAthleteAttendance = (athleteId: Id<"athlete"> | null, q: ReportFilters) => {
  const api = useApi();
  return useQuery({
    queryKey: reportKeys.athlete(athleteId ?? "", q),
    queryFn: () => api.athleteAttendance(athleteId!, q),
    enabled: !!athleteId,
  });
};

export const useReport = (q: RunReportInput, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: reportKeys.run(q),
    queryFn: () => api.runReport(q),
    placeholderData: keepPreviousData,
    enabled,
  });
};

/** One athlete's term review; keeps the previous result while the period or copy changes. */
export const useTermReview = (
  athleteId: Id<"athlete"> | null,
  q: TermReviewQuery,
  enabled = true,
) => {
  const api = useApi();
  return useQuery({
    queryKey: reportKeys.termReview(athleteId ?? "", q),
    queryFn: () => api.termReview(athleteId!, q),
    placeholderData: keepPreviousData,
    enabled: enabled && !!athleteId,
  });
};

/** The count of shared saved reports (the layout overview, G5); off with `enabled = false`. */
export const useSavedReportSummary = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: reportKeys.savedSummary(),
    queryFn: () => api.savedReportSummary(),
    enabled,
  });
};

export const useReportDigestPreview = (
  scheduleId: ReportScheduleId | null,
  recipientUserId?: Id<"user">,
) => {
  const api = useApi();
  return useQuery({
    queryKey: reportKeys.digest(scheduleId ?? "", recipientUserId),
    queryFn: () => api.previewReportDigest({ scheduleId: scheduleId!, recipientUserId }),
    enabled: !!scheduleId,
    retry: false,
  });
};

// --- dashboard analytics (../analytics) --------------------------------------------------------
// Under "reports", so every write that invalidates reports refreshes the dashboards too.

const ANALYTICS_STALE = 60_000;

export const useDevelopmentStats = (q?: AnalyticsQuery, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: reportKeys.analytics("development", q),
    queryFn: () => api.developmentStats(q),
    staleTime: ANALYTICS_STALE,
    enabled,
  });
};

/**
 * CSV export (audited) — a background job (row 20.14): answers the job at once and refreshes the
 * notification centre, where it runs and then offers the file.
 */
export const useExportReport = () => {
  const follow = useFollowJobs();
  return useExportReportMutation({
    onSuccess: () => {
      void follow();
    },
  });
};

/**
 * A term review as CSV, or the review itself to print as PDF (audited either way). The
 * console turns the result into a download or a print.
 */
export const useExportTermReview = () => {
  const api = useApi();
  return useMutation({
    mutationFn: (
      input: TermReviewQuery & {
        athleteId: Id<"athlete">;
        format: TermReviewFormat;
        /** ACA-3228: why the member needs a copy that names the athlete. */
        reason?: ReportExportReason;
        idempotencyKey?: string;
      },
    ) =>
      api.exportTermReview({
        ...input,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      }),
  });
};

/**
 * Print / save as PDF of a report (ACA-3228): the server checks the reason step and records the
 * print (`report.exported`, format `print`); the console opens the print window only on success.
 * Refreshes the audit log, so the export history beside the report shows the print.
 */
export const useRecordReportPrint = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ExportReportInput & { idempotencyKey?: string }) =>
      api.recordReportPrint({
        ...input,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["audit"] });
    },
  });
};
