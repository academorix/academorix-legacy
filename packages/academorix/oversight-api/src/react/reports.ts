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
