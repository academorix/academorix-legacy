import { useOversightRead, useOversightWrite } from "./hooks";

/** The catalogue in groups, the scheduled sends and the head's counts. */
export const useReports = () => useOversightRead("reports", "listReports");

/** The minister's monthly report as data (the latest month when none is given). */
export const useMinisterReport = (month?: string) =>
  useOversightRead("reports", "getMinisterReport", { month });

/** The record of exports, newest first. */
export const useReportExports = () => useOversightRead("reports", "listReportExports");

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

/** Removes a schedule. The scheduled list and its counts follow. */
export const useRemoveReportSchedule = () => useOversightWrite("removeReportSchedule", ["reports"]);
