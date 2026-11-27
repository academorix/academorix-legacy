import { useOversightRead, useOversightWrite } from "./hooks";

/*
 * EXPORTS hooks. `useExportJob` (./export-job.ts) runs a whole export for a screen (request, poll,
 * download); these are the pieces. A job adds its line to the record of exports, so the log and
 * the audit log are asked again after a request or a download.
 */

/** Starts a server-made export. */
export const useRequestExport = () => useOversightWrite("requestExport", ["reports", "audit"]);

/** The academy's own export of its log of openings (the academy's session). */
export const useRequestOpeningsExport = () => useOversightWrite("requestOpeningsExport", []);

/** A job as it is now. Pass `poll` to ask again while it is queued or running. */
export const useExport = (exportId: string | null, poll = false) =>
  useOversightRead(
    "exports",
    "getExport",
    { exportId: exportId ?? "" },
    { enabled: exportId !== null, gcTime: 0, refetchInterval: poll ? 1000 : undefined },
  );

/** A signed link for a ready file (5 minutes). Each press is a new intent. */
export const useCreateExportDownload = () => useOversightWrite("createExportDownload", ["audit"]);

export const useCancelExport = () => useOversightWrite("cancelExport", ["reports", "audit"]);
