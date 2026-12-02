import type { Id, ScoutingSubject } from "@academorix/domain";
import { useMutation } from "@tanstack/react-query";

import type { AcademorixClient } from "../client";

import { useApi } from "./api-context";

import { useTestSessionList } from "../generated/hooks/development";
import { endpointKeys } from "../generated/query-keys";

/*
 * Development hooks (performance tests, pathways, scouting, awards). Every key sits under
 * "development" (the assessments, the overview and an athlete's gradings under "athlete", so
 * saving a card refreshes them), so a development write refreshes exactly these screens (plus
 * "admin" / "athlete" roots where a write moves the card or opens a transfer).
 *
 * Generated (ACA-183): 19 reads and 19 writes come from `generated/hooks/development.ts`
 * (`pnpm gen:hooks`; resource "development" in services/endpoints.json, the "development"
 * domain of hooks.config.json). Each read is keyed [<root>, <name>, params]; a write refreshes
 * "development" and the roots its reads are keyed under (the three athlete reads among them), and
 * the extra roots it listed before (admin, athlete, family, enrollment, playerCard, goals). This
 * file keeps the names and arguments screens import.
 *
 * Stays here, with its reason:
 *   - `useShareAward`: a one-shot read taken on a press (the share text is built when the person
 *     taps Share), never cached; it is a mutation.
 *   - `useExportCertificatesPdf`: a PDF built on a press, never cached.
 */

export const developmentKeys = {
  battery: (teamId: string) => endpointKeys.development.testBattery(teamId),
  sessions: (teamId?: string) => endpointKeys.development.testSessionList(teamId ? { teamId } : {}),
  session: (id: string) => endpointKeys.development.testSession(id),
  board: (teamId: string) => endpointKeys.development.teamTestBoard(teamId),
  athlete: (athleteId: string) => endpointKeys.development.athletePerformance(athleteId),
  /** Under "athlete" too, so saving a card (`useUpdateAttributes`) refreshes it. */
  assessments: (athleteId: string) => endpointKeys.development.athleteAssessments(athleteId),
  /** Under "athlete" too, so saving any assessment refreshes it. */
  overview: endpointKeys.development.developmentOverview(),
  norms: (testKey: string) => endpointKeys.development.normTable(testKey),
  pbSuggestions: (q?: object) => endpointKeys.development.pbSuggestions(q ?? {}),
  pathways: endpointKeys.development.pathways(),
  pathway: (id: string) => endpointKeys.development.pathwayBoard(id),
  scouting: endpointKeys.development.scoutingOverview(),
  scoutingNotes: (subject: ScoutingSubject) => endpointKeys.development.scoutingNotes(subject),
  templates: endpointKeys.development.awardTemplates(),
  awards: (q?: object) => endpointKeys.development.awards(q ?? {}),
  gradings: (q?: object) => endpointKeys.development.gradings(q ?? {}),
  grading: (id: string) => endpointKeys.development.grading(id),
  readiness: (teamId: string) => endpointKeys.development.gradingReadiness(teamId),
  /** Under "athlete" too, so a passed grading refreshes the athlete page. */
  athleteGradings: (athleteId: string) => endpointKeys.development.athleteGradings(athleteId),
};

export {
  useAthleteAssessments,
  useAthleteGradings,
  useAthletePerformance,
  useAwardTemplates,
  useAwards,
  useDevelopmentOverview,
  useGrading,
  useGradingReadiness,
  useGradings,
  useNormTable,
  usePathwayBoard,
  usePathways,
  usePbSuggestions,
  useScoutingNotes,
  useScoutingOverview,
  useTeamTestBoard,
  useTestBattery,
  useTestSession,
  useSaveNormTableMutation as useSaveNormTable,
  useRecordTestResultsMutation as useRecordTestResults,
  useDecidePbSuggestionMutation as useDecidePbSuggestion,
  useSavePathwayMutation as useSavePathway,
  useRecommendForPromotionMutation as useRecommendForPromotion,
  usePromoteAthleteMutation as usePromoteAthlete,
  useAddScoutingNoteMutation as useAddScoutingNote,
  useSaveProspectMutation as useSaveProspect,
  useSaveWatchListMutation as useSaveWatchList,
  useSetWatchListEntryMutation as useSetWatchListEntry,
  useInviteProspectToTrialMutation as useInviteProspectToTrial,
  useSaveAwardTemplateMutation as useSaveAwardTemplate,
  useIssueAwardMutation as useIssueAward,
  useRevokeAwardMutation as useRevokeAward,
  useCreateGradingMutation as useCreateGrading,
  useUpdateGradingMutation as useUpdateGrading,
  useRecordGradingResultMutation as useRecordGradingResult,
  useCompleteGradingMutation as useCompleteGrading,
  useCancelGradingMutation as useCancelGrading,
} from "../generated/hooks/development";

export const useTestSessions = (teamId?: Id<"team">) =>
  useTestSessionList(teamId ? { teamId } : undefined);

/** A one-shot read (not cached): the share text is built when the person taps Share. */
export const useShareAward = () => {
  const api = useApi();
  return useMutation({ mutationFn: (awardId: Id<"award">) => api.shareAward(awardId) });
};

/** Certificates as one printable PDF (staff); the screen saves or opens the file. */
export const useExportCertificatesPdf = () => {
  const api = useApi();
  return useMutation({
    mutationFn: (q: Parameters<AcademorixClient["exportCertificatesPdf"]>[0]) =>
      api.exportCertificatesPdf(q),
  });
};
