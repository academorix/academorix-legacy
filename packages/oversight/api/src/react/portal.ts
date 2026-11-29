import { useOversightInfiniteList, useOversightRead, useOversightWrite } from "./hooks";

/** How other academy software reports: the import API's guide, public. */
export const usePortalApiGuide = () => useOversightRead("portal", "getPortalApiGuide");

/** The academy portal's home: requirements, the next report, findings, the licence. */
export const usePortalHome = () => useOversightRead("portal", "getPortalHome");

/** The quarterly report's steps and its table, opened with the last numbers. */
export const usePortalReportForm = () => useOversightRead("portal", "getPortalReportForm");

/** Sends the quarterly report; the home then shows it as sent and in review. */
export const useSubmitPortalReport = () => useOversightWrite("submitPortalReport", ["portal"]);

/** The cases against the academy signed in to the portal, and what may be appealed: a cursor page at a time. */
export const usePortalCases = () => useOversightInfiniteList("portal", "listPortalCases");
/** The academy's own view of its appeal against a case. */
export const usePortalAppeal = (caseId: string | null) =>
  useOversightRead(
    "portal",
    "getPortalAppeal",
    { caseId: caseId ?? "" },
    { enabled: caseId !== null },
  );
/** The academy files its appeal through its portal session (documents by file id). */
export const useFileAppealAsAcademy = () => useOversightWrite("fileAppealAsAcademy", ["portal"]);
