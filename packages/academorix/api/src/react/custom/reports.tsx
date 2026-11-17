import type { Id, ReportFilters, ReportScheduleId, TermReviewFormat } from "@academorix/domain";
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";

import type { AnalyticsQuery } from "../../analytics";
import type { AttendanceAnalyticsQuery, RunReportInput, TermReviewQuery } from "../../reports";
import { newIdempotencyKey } from "../../idempotency";
import { useApi } from "../api-context";
import { useFollowJobs } from "../notifications";

/*
 * Reports & analytics hooks. Every read sits under "reports"; the figures are derived at
 * read time, so a write anywhere else (a register, a payment) shows up on the next fetch.
 * Reports keep the previous result while filters change, so charts don't flash empty.
 *
 * Generated (F15): the catalogue, attendance analytics, term-review athletes, saved reports,
 * schedules, recipients and owner snapshot reads and the three saved-report and schedule writes
 * come from `generated/hooks/reports.ts`; the file next to this one (`../reports.tsx`)
 * re-exports them. What stays here is hand-written: the reads with a positional argument
 * (`useAthleteAttendance`, `useTermReview`, `useReportDigestPreview`), `useReport` (a POST that
 * only reads), the dashboard analytics reads (they filter by a branch scope, which the hook
 * generator's scope rule leaves to the owner's decision) with `useDevelopmentStats` and
 * `useFrontDeskToday` (other services), the two exports (a job to follow, a download) and
 * `reportKeys`.
 */

/** The generated reads key as `[root, name, params]`: every key here keeps its `[root, name]` prefix. */
export const reportKeys = {
  catalog: () => ["reports", "catalog"] as const,
  attendance: (q: AttendanceAnalyticsQuery) => ["reports", "attendance", q] as const,
  athlete: (id: string, q: ReportFilters) => ["reports", "athlete", id, q] as const,
  run: (q: RunReportInput) => ["reports", "run", q] as const,
  termReviewAthletes: () => ["reports", "term-review", "athletes"] as const,
  termReview: (id: string, q: TermReviewQuery) => ["reports", "term-review", id, q] as const,
  saved: () => ["reports", "saved"] as const,
  schedules: () => ["reports", "schedules"] as const,
  recipients: () => ["reports", "recipients"] as const,
  digest: (id: string, userId?: string) => ["reports", "digest", id, userId ?? "first"] as const,
  snapshot: () => ["reports", "snapshot"] as const,
  analytics: (kind: string, q?: AnalyticsQuery) =>
    ["reports", "analytics", kind, q?.branchScopeId ?? null, q?.teamId ?? null] as const,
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

// --- exports -----------------------------------------------------------------------------------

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
