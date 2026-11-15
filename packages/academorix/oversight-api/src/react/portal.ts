import { useOversightRead, useOversightWrite } from "./hooks";

/** How other academy software reports: the import API's guide, public. */
export const usePortalApiGuide = () => useOversightRead("portal", "getPortalApiGuide");

/** The academy portal's home: requirements, the next report, findings, the licence. */
export const usePortalHome = () => useOversightRead("portal", "getPortalHome");

/** The quarterly report's steps and its table, opened with the last numbers. */
export const usePortalReportForm = () => useOversightRead("portal", "getPortalReportForm");

/** Sends the quarterly report; the home then shows it as sent and in review. */
export const useSubmitPortalReport = () => useOversightWrite("submitPortalReport", ["portal"]);
