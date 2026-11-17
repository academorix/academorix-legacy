import { useOversightRead, useOversightWrite } from "./hooks";

/*
 * A boundary import is a job on the server: start it with an uploaded file, read its findings
 * (poll while `reading`), then apply it or discard it. Applying changes the boundaries and the map's
 * planning zones; both writes are lines of the audit log.
 */
const APPLIED = ["settings", "map", "audit"] as const;

export const useStartBoundaryImport = () => useOversightWrite("startBoundaryImport", ["settings"]);
/** The job, asked again every second while it is `reading`. */
export const useBoundaryImport = (importId: string | null, reading = true) =>
  useOversightRead(
    "settings",
    "getBoundaryImport",
    { importId: importId ?? "" },
    {
      enabled: importId !== null,
      refetchInterval: reading ? 1000 : undefined,
      staleTime: 0,
    },
  );
export const useApplyBoundaryImport = () => useOversightWrite("applyBoundaryImport", APPLIED);
export const useDiscardBoundaryImport = () =>
  useOversightWrite("discardBoundaryImport", ["settings", "audit"]);
