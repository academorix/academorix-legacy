import type { Id, ReportFilters, ReportScheduleId } from "@academorix/domain";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type {
  AttendanceAnalyticsQuery,
  RunReportInput,
  SaveReportInput,
  SaveReportScheduleInput,
} from "../reports";
import { newIdempotencyKey } from "../idempotency";
import { useApi } from "./api-context";

/*
 * Reports & analytics hooks. Every read sits under "reports"; the figures are derived at
 * read time, so a write anywhere else (a register, a payment) shows up on the next fetch.
 * Reports keep the previous result while filters change, so charts don't flash empty.
 */

export const reportKeys = {
  catalog: () => ["reports", "catalog"] as const,
  attendance: (q: AttendanceAnalyticsQuery) => ["reports", "attendance", q] as const,
  athlete: (id: string, q: ReportFilters) => ["reports", "athlete", id, q] as const,
  run: (q: RunReportInput) => ["reports", "run", q] as const,
  saved: () => ["reports", "saved"] as const,
  schedules: () => ["reports", "schedules"] as const,
  recipients: () => ["reports", "recipients"] as const,
  digest: (id: string, userId?: string) => ["reports", "digest", id, userId ?? "first"] as const,
  snapshot: () => ["reports", "snapshot"] as const,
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

export const useSavedReports = (enabled = true) => {
  const api = useApi();
  return useQuery({ queryKey: reportKeys.saved(), queryFn: () => api.savedReports(), enabled });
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

/** CSV export (audited). The console turns the result into a download. */
export const useExportReport = () => {
  const api = useApi();
  return useMutation({
    mutationFn: (input: RunReportInput & { idempotencyKey?: string }) =>
      api.exportReport({ ...input, idempotencyKey: input.idempotencyKey ?? newIdempotencyKey() }),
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
