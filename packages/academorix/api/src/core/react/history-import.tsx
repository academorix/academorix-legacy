import { usePageWrite } from "./page-write";

/*
 * History import for a migrating academy (history-import.ts). A dry run changes nothing, but every
 * call goes through the same write hook: a fresh idempotency key unless one is passed, then the
 * affected lists refresh.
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
