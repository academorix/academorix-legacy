import type { Id, ReportFilters, ReportScheduleId, TermReviewFormat } from "@academorix/domain";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { AnalyticsQuery } from "../analytics";
import type {
  AttendanceAnalyticsQuery,
  RunReportInput,
  SaveReportInput,
  SaveReportScheduleInput,
  TermReviewQuery,
} from "../reports";
import { newIdempotencyKey } from "../idempotency";
import { useApi } from "./api-context";
import { useFollowJobs } from "./notifications";

/*
 * Reports & analytics hooks. Every read sits under "reports"; the figures are derived at
 * read time, so a write anywhere else (a register, a payment) shows up on the next fetch.
 * Reports keep the previous result while filters change, so charts don't flash empty.
 */

export const reportKeys = {
  /** Every reports read: invalidated after a money write (ACA-1917, reports-refresh.ts). */
  all: () => ["reports"] as const,
  catalog: () => ["reports", "catalog"] as const,
  attendance: (q: AttendanceAnalyticsQuery) => ["reports", "attendance", q] as const,
  athlete: (id: string, q: ReportFilters) => ["reports", "athlete", id, q] as const,
  run: (q: RunReportInput) => ["reports", "run", q] as const,
  termReviewAthletes: () => ["reports", "term-review", "athletes"] as const,
  termReview: (id: string, q: TermReviewQuery) => ["reports", "term-review", id, q] as const,
  saved: () => ["reports", "saved"] as const,
  /** Under `saved`, so a saved-report write refreshes the count too. */
  savedSummary: () => ["reports", "saved", "summary"] as const,
  schedules: () => ["reports", "schedules"] as const,
  recipients: () => ["reports", "recipients"] as const,
  digest: (id: string, userId?: string) => ["reports", "digest", id, userId ?? "first"] as const,
  snapshot: () => ["reports", "snapshot"] as const,
  analytics: (kind: string, q?: AnalyticsQuery) =>
    ["reports", "analytics", kind, q?.branchScopeId ?? null, q?.teamId ?? null] as const,
};

type WithoutKey<T> = Omit<T, "idempotencyKey"> & { idempotencyKey?: string };

export const useReportCatalog = (enabled = true) => {
  const api = useApi();
  return useQuery({ queryKey: reportKeys.catalog(), queryFn: () => api.reportCatalog(), enabled });
};

export const useAttendanceAnalytics = (q: AttendanceAnalyticsQuery, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: reportKeys.attendance(q),
    queryFn: () => api.attendanceAnalytics(q),
    placeholderData: keepPreviousData,
    enabled,
  });
};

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

/** Athletes the caller may open a term review for (teams under their grants). */
export const useTermReviewAthletes = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: reportKeys.termReviewAthletes(),
    queryFn: () => api.termReviewAthletes(),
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

export const useSavedReports = (enabled = true) => {
  const api = useApi();
  return useQuery({ queryKey: reportKeys.saved(), queryFn: () => api.savedReports(), enabled });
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

export const useReportSchedules = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: reportKeys.schedules(),
    queryFn: () => api.reportSchedules(),
    enabled,
  });
};

export const useReportRecipients = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: reportKeys.recipients(),
    queryFn: () => api.reportRecipients(),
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

/** Overview KPI tiles (console) and the snapshot cards (mobile). */
export const useOwnerSnapshot = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: reportKeys.snapshot(),
    queryFn: () => api.ownerSnapshot(),
    enabled,
    staleTime: 60_000,
  });
};

// --- dashboard analytics (../analytics) --------------------------------------------------------
// Under "reports", so every write that invalidates reports refreshes the dashboards too.

const ANALYTICS_STALE = 60_000;

export const useAnalyticsOverview = (q?: AnalyticsQuery, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: reportKeys.analytics("overview", q),
    queryFn: () => api.analyticsOverview(q),
    placeholderData: keepPreviousData,
    staleTime: ANALYTICS_STALE,
    enabled,
  });
};

export const useAttendanceStats = (q?: AnalyticsQuery, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: reportKeys.analytics("attendance", q),
    queryFn: () => api.attendanceStats(q),
    placeholderData: keepPreviousData,
    staleTime: ANALYTICS_STALE,
    enabled,
  });
};

export const useFinanceStats = (q?: AnalyticsQuery, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: reportKeys.analytics("finance", q),
    queryFn: () => api.financeStats(q),
    placeholderData: keepPreviousData,
    staleTime: ANALYTICS_STALE,
    enabled,
  });
};

export const useEnrollmentStats = (q?: AnalyticsQuery, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: reportKeys.analytics("enrollment", q),
    queryFn: () => api.enrollmentStats(q),
    placeholderData: keepPreviousData,
    staleTime: ANALYTICS_STALE,
    enabled,
  });
};

export const useEngagementStats = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: reportKeys.analytics("engagement"),
    queryFn: () => api.engagementStats(),
    staleTime: ANALYTICS_STALE,
    enabled,
  });
};

export const useDevelopmentStats = (q?: AnalyticsQuery, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: reportKeys.analytics("development", q),
    queryFn: () => api.developmentStats(q),
    staleTime: ANALYTICS_STALE,
    enabled,
  });
};

export const useFrontDeskToday = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: reportKeys.analytics("desk"),
    queryFn: () => api.frontDeskToday(),
    staleTime: 30_000,
    enabled,
  });
};

// --- writes -----------------------------------------------------------------------------------

function useReportsWrite<I extends { idempotencyKey: string }, O>(fn: (input: I) => Promise<O>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: WithoutKey<I>) =>
      fn({ ...input, idempotencyKey: input.idempotencyKey ?? newIdempotencyKey() } as I),
    onSettled: () =>
      Promise.all(["reports", "audit"].map((r) => qc.invalidateQueries({ queryKey: [r] }))),
  });
}

/**
 * CSV export (audited) — a background job (row 20.14): answers the job at once and refreshes the
 * notification centre, where it runs and then offers the file.
 */
export const useExportReport = () => {
  const api = useApi();
  const follow = useFollowJobs();
  return useMutation({
    mutationFn: (input: RunReportInput & { idempotencyKey?: string }) =>
      api.exportReport({ ...input, idempotencyKey: input.idempotencyKey ?? newIdempotencyKey() }),
    onSuccess: () => follow(),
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
        idempotencyKey?: string;
      },
    ) =>
      api.exportTermReview({
        ...input,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      }),
  });
};

export const useSaveReport = () => {
  const api = useApi();
  return useReportsWrite((i: SaveReportInput) => api.saveReport(i));
};

export const useRemoveSavedReport = () => {
  const api = useApi();
  return useReportsWrite((i: { idempotencyKey: string; id: SaveReportInput["id"] & string }) =>
    api.removeSavedReport(i as Parameters<typeof api.removeSavedReport>[0]),
  );
};

export const useSaveReportSchedule = () => {
  const api = useApi();
  return useReportsWrite((i: SaveReportScheduleInput) => api.saveReportSchedule(i));
};
