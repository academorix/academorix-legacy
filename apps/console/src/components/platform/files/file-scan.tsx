import { useFileUpload } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import {
  ArrowsRotateRight,
  CircleCheck,
  CircleXmark,
  Clock,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { useQuery } from "@tanstack/react-query";

import { StatusChip } from "@/components/platform/status";
import { useT } from "@/lib/i18n";

import {
  canOpenFile,
  fileScanState,
  fileScanTone,
  FILE_SCAN_HELP_KEYS,
  FILE_SCAN_KEYS,
  isFileScanSettled,
  type FileScanState,
} from "./file-scan-model";

const ICONS = {
  uploading: ArrowsRotateRight,
  scanning: Clock,
  clean: CircleCheck,
  quarantined: CircleXmark,
  unscannable: TriangleExclamation,
} as const;

/**
 * The scan state of a stored file, read from the files service (it decides who may ask). While
 * the file is still moving the read repeats every five seconds; once settled it stops.
 */
export function useFileScan(fileId: Id<"file"> | null | undefined) {
  const { checkStatus } = useFileUpload({ purpose: "document" });
  const q = useQuery({
    queryKey: ["files", "scan", fileId ?? ""],
    queryFn: () => checkStatus(fileId!),
    enabled: !!fileId,
    retry: false,
    refetchOnWindowFocus: false,
    refetchInterval: (query) =>
      query.state.data && isFileScanSettled(fileScanState(query.state.data)) ? false : 5000,
  });
  // A failed read is "still being checked" (never "safe"): the file stays closed.
  const state: FileScanState = fileScanState(q.data);
  return { state, canOpen: canOpenFile(state), isPending: q.isPending && !!fileId, query: q };
}

/** The state as an icon and a word. */
export function FileScanChip({ state }: { state: FileScanState }) {
  const t = useT();
  return (
    <StatusChip icon={ICONS[state]} label={t(FILE_SCAN_KEYS[state])} tone={fileScanTone(state)} />
  );
}

/** What it means for the person, for a file that cannot be opened (nothing for a clean one). */
export function fileScanHelpKey(state: FileScanState) {
  return state === "clean" ? null : FILE_SCAN_HELP_KEYS[state];
}
