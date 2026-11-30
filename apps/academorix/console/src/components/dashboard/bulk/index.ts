/*
 * Bulk sheets shared by several lists (ADR 0010, amendment 2026-11-26): a screen imports this folder,
 * never a file inside it.
 */
export { AssignCoachSheet, type AssignCoachTarget } from "./assign-coach-sheet";
export {
  BulkMessageSheet,
  type BulkMessageSheetProps,
  type MessageTarget,
} from "./bulk-message-sheet";
export { coachesOf, teamDraft, withCoach, type CoachLine } from "./coach-assignment";
