import { useMutation } from "@tanstack/react-query";

import { useApi } from "./api-context";
import { usePageWrite } from "./page-write";

/*
 * History import for a migrating academy (history-import.ts). A dry run changes nothing, but every
 * call goes through the same write hook: a fresh idempotency key unless one is passed, then the
 * affected lists refresh.
 *
 * Undo for an import (MS-1e / ACA-688): the preview is asked when the person presses Undo and is
 * never cached (what an undo would do changes as people work), so it is a mutation-shaped read
 * with no query key; the undo itself is a write. The athlete imports list and the athlete undo are
 * generated hooks (`useAthleteImports`, `useUndoAthleteImportMutation`). The server decides who may
 * and what goes.
 */

/** Past sessions (owner only): refreshes the schedule. */
export const useImportSessionHistory = () => usePageWrite("importSessionHistory", ["schedule"]);
/** Past matches (managers): refreshes the competitions and the matches lists. */
export const useImportPastMatches = () =>
  usePageWrite("importPastMatches", ["competitions", "matches", "schedule"]);
/** Marks of imported sessions (owner only): refreshes registers and attendance. */
export const useImportAttendanceHistory = () =>
  usePageWrite("importAttendanceHistory", ["schedule", "attendance", "registers"]);
/** "Send invites now": releases held invites; refreshes the held count, the chase list and the athletes. */
export const useSendHeldFamilyInvites = () =>
  usePageWrite("sendHeldFamilyInvites", ["invites", "athletes"]);
/** Bulk "set season" for teams. */
export const useSetTeamsSeason = () => usePageWrite("setTeamsSeason", ["myTeams", "team"]);
/** Bulk "change one field" for teams (T19); a head coach change also refreshes the staff list. */
export const useBulkEditTeams = () => usePageWrite("bulkEditTeams", ["myTeams", "team", "staff"]);
/** Start a membership for an existing athlete, optionally without the first invoice. */
export const useStartAthleteMembership = () =>
  usePageWrite("startAthleteMembership", ["memberships", "commerce", "athletes"]);

/** What an undo of this athlete import would do: `mutateAsync(batchId)`; changes nothing. */
export const useAthleteImportUndoPreview = () => {
  const api = useApi();
  return useMutation({
    mutationFn: (batchId: string) => api.athleteImportUndoPreview({ batchId }),
  });
};

/** What an undo of this session-history import would do: `mutateAsync(batchId)`; changes nothing. */
export const useSessionHistoryUndoPreview = () => {
  const api = useApi();
  return useMutation({
    mutationFn: (batchId: string) => api.sessionHistoryUndoPreview({ batchId }),
  });
};

/** What an undo of this attendance-history import would do: `mutateAsync(batchId)`; changes nothing. */
export const useAttendanceHistoryUndoPreview = () => {
  const api = useApi();
  return useMutation({
    mutationFn: (batchId: string) => api.attendanceHistoryUndoPreview({ batchId }),
  });
};

/** Undo a session-history import: refreshes the schedule and the attendance figures. */
export const useUndoSessionHistory = () =>
  usePageWrite("undoSessionHistory", ["schedule", "attendance", "registers", "reports"]);
/** Undo an attendance-history import: refreshes registers, attendance and the reports. */
export const useUndoAttendanceHistory = () =>
  usePageWrite("undoAttendanceHistory", ["schedule", "attendance", "registers", "reports"]);
