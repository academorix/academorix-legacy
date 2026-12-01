import type { ReportExportsQuery } from "../../contracts/reports";
import { useOversightRead, useOversightWrite } from "./hooks";

/** The catalogue in groups, the scheduled sends and the head's counts. */
export const useReports = () => useOversightRead("reports", "listReports");

/** The minister's monthly report as data (the latest month when none is given). */
export const useMinisterReport = (month?: string) =>
  useOversightRead("reports", "getMinisterReport", { month });

/** The record of exports, newest first, one page (a screen's list reads it with `useCursorList`). */
export const useReportExports = (query: ReportExportsQuery = {}) =>
  useOversightRead("reports", "listReportExports", query);

/** Records an export. The record and the catalogue's "last run" follow. */
export const useRecordReportExport = () => useOversightWrite("recordReportExport", ["reports"]);

export const useSetReportStarred = () => useOversightWrite("setReportStarred", ["reports"]);

/** One report as data, cut to the caller's reach (every report but the minister's). */
export const useReport = (reportId: string) =>
  useOversightRead("reports", "getReport", { reportId });

/** What the "Schedule a report" sheet offers; asked only while the sheet is open. */
export const useReportScheduleOptions = (enabled = true) =>
  useOversightRead("reports", "getReportScheduleOptions", undefined, { enabled });

/** Schedules a report. The catalogue's scheduled list and its counts follow. */
export const useScheduleReport = () => useOversightWrite("scheduleReport", ["reports"]);

/** Changes a schedule's times, recipients, format and editions. The scheduled list follows. */
export const useUpdateReportSchedule = () =>
  useOversightWrite("updateReportSchedule", ["reports", "audit"]);

/** Sends a schedule's report once now. The runs, the schedules and the audit log follow. */
export const useSendReportNow = () =>
  useOversightWrite("sendReportNow", ["reports", "access", "entities", "audit"]);

/** Removes a schedule. The scheduled list and its counts follow. */
export const useRemoveReportSchedule = () => useOversightWrite("removeReportSchedule", ["reports"]);

/** The runs of the caller's schedules with what became of each message (poll while one is queued). */
export const useScheduledRuns = (scheduleId?: string, poll = false) =>
  useOversightRead(
    "reports",
    "listScheduledRuns",
    { scheduleId },
    { refetchInterval: poll ? 1000 : undefined },
  );

/** Asks again for a message that failed. The runs, the schedules and the audit log follow. */
export const useRetryDelivery = () =>
  useOversightWrite("retryDelivery", ["reports", "access", "entities", "audit"]);
