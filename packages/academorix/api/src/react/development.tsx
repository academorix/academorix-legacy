import type {
  GradingSessionStatus,
  Id,
  ScoutingSubject,
  SuggestionStatus,
} from "@academorix/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { AcademorixClient } from "../client";
import { newIdempotencyKey } from "../idempotency";
import { useApi } from "./api-context";

/*
 * Development hooks (performance tests, pathways, scouting, awards). Every key sits under
 * "development", so a development write refreshes exactly these screens (plus "admin" /
 * "athlete" roots where a write moves the card or opens a transfer).
 */

export const developmentKeys = {
  battery: (teamId: string) => ["development", "battery", teamId] as const,
  sessions: (teamId?: string) => ["development", "sessions", teamId ?? "all"] as const,
  session: (id: string) => ["development", "session", id] as const,
  board: (teamId: string) => ["development", "board", teamId] as const,
  athlete: (athleteId: string) => ["development", "athlete", athleteId] as const,
  /** Under "athlete" too, so saving a card (`useUpdateAttributes`) refreshes it. */
  assessments: (athleteId: string) => ["athlete", athleteId, "assessments"] as const,
  /** Under "athlete" too, so saving any assessment refreshes it. */
  overview: ["athlete", "development-overview"] as const,
  norms: (testKey: string) => ["development", "norms", testKey] as const,
  pbSuggestions: (q?: object) => ["development", "pbSuggestions", q ?? {}] as const,
  pathways: ["development", "pathways"] as const,
  pathway: (id: string) => ["development", "pathway", id] as const,
  scouting: ["development", "scouting"] as const,
  scoutingNotes: (subject: ScoutingSubject) => ["development", "scoutingNotes", subject] as const,
  templates: ["development", "awardTemplates"] as const,
  awards: (q?: object) => ["development", "awards", q ?? {}] as const,
  gradings: (q?: object) => ["development", "gradings", q ?? {}] as const,
  grading: (id: string) => ["development", "grading", id] as const,
  readiness: (teamId: string) => ["development", "gradingReadiness", teamId] as const,
  /** Under "athlete" too, so a passed grading refreshes the athlete page. */
  athleteGradings: (athleteId: string) => ["athlete", athleteId, "gradings"] as const,
};

type Arg<K extends keyof AcademorixClient> = AcademorixClient[K] extends (
  a: infer A,
  ...r: never[]
) => unknown
  ? A
  : never;
type WithoutKey<T> = Omit<T, "idempotencyKey"> & { idempotencyKey?: string };

function useDevelopmentWrite<K extends keyof AcademorixClient>(
  method: K,
  extra: readonly string[] = [],
) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: WithoutKey<Arg<K>>) => {
      const full = {
        ...input,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      } as Arg<K>;
      return (
        api[method] as (
          a: Arg<K>,
        ) => Promise<Awaited<ReturnType<Extract<AcademorixClient[K], (...a: never[]) => unknown>>>>
      )(full);
    },
    onSettled: () =>
      Promise.all(["development", ...extra].map((r) => qc.invalidateQueries({ queryKey: [r] }))),
  });
}

// --- performance tests ---------------------------------------------------------------------------
export const useTestBattery = (teamId: Id<"team"> | null | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: developmentKeys.battery(teamId ?? ""),
    queryFn: () => api.testBattery(teamId!),
    enabled: !!teamId,
  });
};
export const useTestSessions = (teamId?: Id<"team">) => {
  const api = useApi();
  return useQuery({
    queryKey: developmentKeys.sessions(teamId),
    queryFn: () => api.testSessions(teamId ? { teamId } : {}),
  });
};
export const useTestSession = (id: Id<"testSession"> | null | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: developmentKeys.session(id ?? ""),
    queryFn: () => api.testSession(id!),
    enabled: !!id,
  });
};
export const useTeamTestBoard = (teamId: Id<"team"> | null | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: developmentKeys.board(teamId ?? ""),
    queryFn: () => api.teamTestBoard(teamId!),
    enabled: !!teamId,
  });
};
export const useAthletePerformance = (athleteId: Id<"athlete"> | null | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: developmentKeys.athlete(athleteId ?? ""),
    queryFn: () => api.athletePerformance(athleteId!),
    enabled: !!athleteId,
  });
};
export const useAthleteAssessments = (athleteId: Id<"athlete"> | null | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: developmentKeys.assessments(athleteId ?? ""),
    queryFn: () => api.athleteAssessments(athleteId!),
    enabled: !!athleteId,
  });
};
export const useDevelopmentOverview = () => {
  const api = useApi();
  return useQuery({ queryKey: developmentKeys.overview, queryFn: () => api.developmentOverview() });
};
export const useNormTable = (testKey: string | null | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: developmentKeys.norms(testKey ?? ""),
    queryFn: () => api.normTable(testKey!),
    enabled: !!testKey,
  });
};
/** Owners / admins: save (or, with no rows, reset) the academy's norms for one test. */
export const useSaveNormTable = () => useDevelopmentWrite("saveNormTable");
export const usePbSuggestions = (
  q?: { status?: SuggestionStatus; athleteId?: Id<"athlete"> },
  enabled = true,
) => {
  const api = useApi();
  return useQuery({
    queryKey: developmentKeys.pbSuggestions(q),
    queryFn: () => api.pbSuggestions(q),
    enabled,
  });
};
export const useRecordTestResults = () => useDevelopmentWrite("recordTestResults");
/** Approval writes the card: refresh athlete / admin reads too. */
export const useDecidePbSuggestion = () =>
  useDevelopmentWrite("decidePbSuggestion", ["admin", "athlete", "family"]);

// --- pathways -----------------------------------------------------------------------------------
export const usePathways = () => {
  const api = useApi();
  return useQuery({ queryKey: developmentKeys.pathways, queryFn: () => api.pathways() });
};
export const usePathwayBoard = (id: Id<"pathway"> | null | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: developmentKeys.pathway(id ?? ""),
    queryFn: () => api.pathwayBoard(id!),
    enabled: !!id,
  });
};
export const useSavePathway = () => useDevelopmentWrite("savePathway");
export const useRecommendForPromotion = () => useDevelopmentWrite("recommendForPromotion");
/** Opens a transfer: refresh the athletes / transfers screens too. */
export const usePromoteAthlete = () => useDevelopmentWrite("promoteAthlete", ["admin"]);

// --- scouting -----------------------------------------------------------------------------------
export const useScoutingOverview = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: developmentKeys.scouting,
    queryFn: () => api.scoutingOverview(),
    enabled,
    retry: false,
  });
};
export const useScoutingNotes = (subject: ScoutingSubject | null) => {
  const api = useApi();
  return useQuery({
    queryKey: developmentKeys.scoutingNotes(subject ?? { kind: "athlete", athleteId: "ath_none" }),
    queryFn: () => api.scoutingNotes(subject!),
    enabled: !!subject,
  });
};
export const useAddScoutingNote = () => useDevelopmentWrite("addScoutingNote");
export const useSaveProspect = () => useDevelopmentWrite("saveProspect");
export const useSaveWatchList = () => useDevelopmentWrite("saveWatchList");
export const useSetWatchListEntry = () => useDevelopmentWrite("setWatchListEntry");
/** May create a CRM lead: refresh "enrollment" reads too. */
export const useInviteProspectToTrial = () =>
  useDevelopmentWrite("inviteProspectToTrial", ["enrollment", "admin"]);

// --- awards -------------------------------------------------------------------------------------
export const useAwardTemplates = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: developmentKeys.templates,
    queryFn: () => api.awardTemplates(),
    enabled,
  });
};
export const useAwards = (
  q?: { athleteId?: Id<"athlete">; templateId?: Id<"awardTemplate"> },
  enabled = true,
) => {
  const api = useApi();
  return useQuery({ queryKey: developmentKeys.awards(q), queryFn: () => api.awards(q), enabled });
};
export const useSaveAwardTemplate = () => useDevelopmentWrite("saveAwardTemplate");
export const useIssueAward = () => useDevelopmentWrite("issueAward");
export const useRevokeAward = () => useDevelopmentWrite("revokeAward");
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

// --- gradings (row 2.34) --------------------------------------------------------------------------
export const useGradings = (
  q?: { teamId?: Id<"team">; status?: GradingSessionStatus },
  enabled = true,
) => {
  const api = useApi();
  return useQuery({
    queryKey: developmentKeys.gradings(q),
    queryFn: () => api.gradings(q),
    enabled,
  });
};
export const useGrading = (id: Id<"gradingSession"> | null | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: developmentKeys.grading(id ?? ""),
    queryFn: () => api.grading(id!),
    enabled: !!id,
  });
};
export const useGradingReadiness = (teamId: Id<"team"> | null | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: developmentKeys.readiness(teamId ?? ""),
    queryFn: () => api.gradingReadiness(teamId!),
    enabled: !!teamId,
  });
};
export const useAthleteGradings = (athleteId: Id<"athlete"> | null | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: developmentKeys.athleteGradings(athleteId ?? ""),
    queryFn: () => api.athleteGradings(athleteId!),
    enabled: !!athleteId,
  });
};
// A pass moves the card and issues awards: refresh the athlete roots too.
export const useCreateGrading = () => useDevelopmentWrite("createGrading");
export const useUpdateGrading = () => useDevelopmentWrite("updateGrading");
export const useRecordGradingResult = () =>
  useDevelopmentWrite("recordGradingResult", ["athlete", "playerCard", "goals"]);
export const useCompleteGrading = () => useDevelopmentWrite("completeGrading");
export const useCancelGrading = () => useDevelopmentWrite("cancelGrading");
