import type { AuditQuery } from "../../contracts/audit";
import { useOversightRead, useOversightWrite } from "./hooks";

/** The audit log, newest first. */
export const useAuditEntries = (query: AuditQuery = {}, enabled = true) =>
  useOversightRead("audit", "listAuditEntries", query, { enabled, keepPrevious: true });

/** What the log can be filtered by, and the auditor's access for whoever may change it. */
export const useAuditOptions = (enabled = true) =>
  useOversightRead("audit", "getAuditOptions", undefined, { enabled });

/** An export is itself a line of the log. */
export const useRecordAuditExport = () => useOversightWrite("recordAuditExport", ["audit"]);

export const useSetAuditAccessEnd = () => useOversightWrite("setAuditAccessEnd", ["audit"]);

/** The internal auditor's own workspace. */
export const useAuditWorkspace = (enabled = true) =>
  useOversightRead("audit", "getAuditWorkspace", undefined, { enabled });

export const useAddAuditNote = () => useOversightWrite("addAuditNote", ["audit"]);
export const useShareAuditPapers = () => useOversightWrite("shareAuditPapers", ["audit"]);
