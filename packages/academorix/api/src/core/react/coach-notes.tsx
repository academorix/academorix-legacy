/*
 * Coach notes. Generated (row 14.4): the hooks come from `generated/hooks/coach-notes.ts`
 * (`pnpm academorix gen hooks`); this file keeps the names screens import. Keys sit under "coachNotes" and
 * a write refreshes every "coachNotes" read — the feed and the athlete's list show the same note.
 *
 *   useAthleteNotes(athleteId | null)     one athlete's notes
 *   useCoachNotes({ teamId }?)            the coach's feed (useInfiniteCoachNotes page by page)
 */

export {
  useAddCoachNoteMutation as useAddCoachNote,
  useAthleteNotes,
  useCoachNotes,
  useInfiniteCoachNotes,
  useSetCoachNoteVisibilityMutation as useSetCoachNoteVisibility,
} from "../generated/hooks/coach-notes";
