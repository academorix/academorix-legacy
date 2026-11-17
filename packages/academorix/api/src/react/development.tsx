/*
 * Development hooks (performance tests, pathways, scouting, awards, gradings). Every key sits
 * under "development" (or "athlete" for the three reads the athlete writes also refresh).
 *
 * Generated (F15): 17 reads and 19 writes come from `generated/hooks/development.ts`
 * (`pnpm gen:hooks`); the rest (`useTestSessions`, `useScoutingNotes`, the two one-shot calls,
 * `developmentKeys`) moved unchanged to `custom/development.tsx`. This file keeps the names
 * screens import.
 */

export {
  useAddScoutingNoteMutation as useAddScoutingNote,
  useAthleteAssessments,
  useAthleteGradings,
  useAthletePerformance,
  useAwardTemplates,
  useAwards,
  useCancelGradingMutation as useCancelGrading,
  useCompleteGradingMutation as useCompleteGrading,
  useCreateGradingMutation as useCreateGrading,
  useDecidePbSuggestionMutation as useDecidePbSuggestion,
  useDevelopmentOverview,
  useGrading,
  useGradingReadiness,
  useGradings,
  useInviteProspectToTrialMutation as useInviteProspectToTrial,
  useIssueAwardMutation as useIssueAward,
  useNormTable,
  usePathwayBoard,
  usePathways,
  usePbSuggestions,
  usePromoteAthleteMutation as usePromoteAthlete,
  useRecommendForPromotionMutation as useRecommendForPromotion,
  useRecordGradingResultMutation as useRecordGradingResult,
  useRecordTestResultsMutation as useRecordTestResults,
  useRevokeAwardMutation as useRevokeAward,
  useSaveAwardTemplateMutation as useSaveAwardTemplate,
  useSaveNormTableMutation as useSaveNormTable,
  useSavePathwayMutation as useSavePathway,
  useSaveProspectMutation as useSaveProspect,
  useSaveWatchListMutation as useSaveWatchList,
  useScoutingOverview,
  useSetWatchListEntryMutation as useSetWatchListEntry,
  useTeamTestBoard,
  useTestBattery,
  useTestSession,
  useUpdateGradingMutation as useUpdateGrading,
} from "../generated/hooks/development";
export * from "./custom/development";
