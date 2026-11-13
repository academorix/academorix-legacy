import type { Id, SportKey } from "@academorix/domain";
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type UseMutationOptions,
} from "@tanstack/react-query";

import type { AcademorixClient } from "../client";
import { withIdempotencyKey } from "../endpoint-registry";
import { newIdempotencyKey } from "../idempotency";
import type { StudioDrillQuery } from "../studio";
import { useApi } from "./api-context";

/*
 * Coach Studio hooks. Every key sits under "studio", so any Studio write refreshes the
 * Studio screens; attaching to a session also refreshes the Agenda reads ("event",
 * "events", "admin") that show the attachment.
 */

export const studioKeys = {
  all: ["studio"] as const,
  teams: ["studio", "teams"] as const,
  squad: (teamId: string, eventId?: string | null) =>
    ["studio", "squad", teamId, eventId ?? null] as const,
  boards: (teamId?: string) => ["studio", "boards", teamId ?? "all"] as const,
  board: (id: string) => ["studio", "board", id] as const,
  drills: (q?: StudioDrillQuery) => ["studio", "drills", q ?? {}] as const,
  plans: (teamId?: string) => ["studio", "plans", teamId ?? "all"] as const,
  plan: (id: string) => ["studio", "plan", id] as const,
  lineups: (teamId?: string) => ["studio", "lineups", teamId ?? "all"] as const,
  lineup: (id: string) => ["studio", "lineup", id] as const,
  formations: (sportKey?: string) => ["studio", "formations", sportKey ?? "all"] as const,
  props: ["studio", "props"] as const,
  curricula: (q?: object) => ["studio", "curricula", q ?? {}] as const,
  curriculum: (id: string) => ["studio", "curriculum", id] as const,
  session: (eventId: string) => ["studio", "session", eventId] as const,
  myRoles: ["studio", "myRoles"] as const,
  myRole: (id: string, athleteId?: string) => ["studio", "myRole", id, athleteId ?? null] as const,
  teamEventMap: (teamId: string, sessionId?: string) =>
    ["studio", "eventMap", "team", teamId, sessionId ?? null] as const,
  athleteEventMap: (athleteId: string) => ["studio", "eventMap", "athlete", athleteId] as const,
};

export const useStudioTeams = (enabled = true) => {
  const api = useApi();
  return useQuery({ queryKey: studioKeys.teams, queryFn: () => api.studioTeams(), enabled });
};

export const useStudioSquad = (
  teamId: Id<"team"> | null | undefined,
  eventId?: Id<"event"> | null,
) => {
  const api = useApi();
  return useQuery({
    queryKey: studioKeys.squad(teamId ?? "", eventId),
    queryFn: () => api.studioSquad({ teamId: teamId!, eventId: eventId ?? null }),
    enabled: !!teamId,
  });
};

export const useStudioBoards = (teamId?: Id<"team">) => {
  const api = useApi();
  return useQuery({
    queryKey: studioKeys.boards(teamId),
    queryFn: () => api.studioBoards({ teamId }),
  });
};

export const useStudioBoard = (id: Id<"board"> | null | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: studioKeys.board(id ?? ""),
    queryFn: () => api.studioBoard(id!),
    enabled: !!id,
  });
};

export const useStudioDrills = (q?: StudioDrillQuery) => {
  const api = useApi();
  return useQuery({ queryKey: studioKeys.drills(q), queryFn: () => api.studioDrills(q) });
};

export const useStudioCurricula = (q?: { sportKey?: SportKey; teamId?: Id<"team"> }) => {
  const api = useApi();
  return useQuery({
    queryKey: studioKeys.curricula(q),
    queryFn: () => api.studioCurricula(q),
  });
};

export const useStudioCurriculum = (id: Id<"curriculum"> | null | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: studioKeys.curriculum(id ?? ""),
    queryFn: () => api.studioCurriculum(id!),
    enabled: !!id,
  });
};

export const useStudioPlans = (teamId?: Id<"team">) => {
  const api = useApi();
  return useQuery({
    queryKey: studioKeys.plans(teamId),
    queryFn: () => api.studioPlans({ teamId }),
  });
};

export const useStudioPlan = (id: Id<"sessionPlan"> | null | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: studioKeys.plan(id ?? ""),
    queryFn: () => api.studioPlan(id!),
    enabled: !!id,
  });
};

export const useStudioLineups = (teamId?: Id<"team">) => {
  const api = useApi();
  return useQuery({
    queryKey: studioKeys.lineups(teamId),
    queryFn: () => api.studioLineups({ teamId }),
  });
};

export const useStudioLineup = (id: Id<"lineup"> | null | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: studioKeys.lineup(id ?? ""),
    queryFn: () => api.studioLineup(id!),
    enabled: !!id,
  });
};

/** The academy's own formations for a sport (staff only — pass `enabled` false otherwise). */
export const useStudioFormations = (sportKey?: SportKey, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: studioKeys.formations(sportKey),
    queryFn: () => api.studioFormations({ sportKey }),
    enabled,
  });
};

/** The academy's Studio props (row 12.25) — staff only, pass `enabled` false otherwise. */
export const useStudioProps = (enabled = true) => {
  const api = useApi();
  return useQuery({ queryKey: studioKeys.props, queryFn: () => api.studioProps(), enabled });
};

export const useSessionStudio = (eventId: Id<"event"> | null | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: studioKeys.session(eventId ?? ""),
    queryFn: () => api.sessionStudio(eventId!),
    enabled: !!eventId,
  });
};

export const useMyRoles = (enabled = true) => {
  const api = useApi();
  return useQuery({ queryKey: studioKeys.myRoles, queryFn: () => api.myRoles(), enabled });
};

export const useMyRole = (
  id: Id<"board"> | Id<"lineup"> | null | undefined,
  athleteId?: Id<"athlete">,
) => {
  const api = useApi();
  return useQuery({
    queryKey: studioKeys.myRole(id ?? "", athleteId),
    queryFn: () => api.myRole({ id: id!, athleteId }),
    enabled: !!id,
  });
};

/** Shot & event map of a team (optionally one session) — coaches and console staff. */
export const useTeamEventMap = (
  teamId: Id<"team"> | null | undefined,
  sessionId?: Id<"event"> | Id<"fixture">,
) => {
  const api = useApi();
  return useQuery({
    queryKey: studioKeys.teamEventMap(teamId ?? "", sessionId),
    queryFn: () => api.teamEventMap({ teamId: teamId!, sessionId }),
    enabled: !!teamId,
  });
};

/** One athlete's maps — their coaches, console staff, the athlete and their guardians. */
export const useAthleteEventMap = (athleteId: Id<"athlete"> | null | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: studioKeys.athleteEventMap(athleteId ?? ""),
    queryFn: () => api.athleteEventMap(athleteId!),
    enabled: !!athleteId,
  });
};

// --- writes: one idempotency key per call (a retry of the same intent reuses the mutation) ---

type Input<M extends keyof AcademorixClient> = AcademorixClient[M] extends (
  input: infer I,
) => unknown
  ? Omit<I, "idempotencyKey">
  : never;

interface StudioWrite<M extends keyof AcademorixClient, R> {
  method: M;
  call: (api: AcademorixClient, input: Input<M> & { idempotencyKey: string }) => Promise<R>;
  alsoInvalidate?: readonly (readonly unknown[])[];
  /** Which "studio" queries the result can't have changed (left alone); default: none. */
  unaffected?: (key: readonly unknown[], result: R) => boolean;
  /** Put the result in the cache before the refetches (the next screen reads it at once). */
  seed?: (qc: QueryClient, result: R) => void;
}

/**
 * A Studio write's mutation options: one idempotency key per call; on success the "studio"
 * queries it may have changed are refetched before the caller's own onSuccess runs.
 */
export function studioWriteOptions<M extends keyof AcademorixClient, R>(
  api: AcademorixClient,
  qc: QueryClient,
  w: StudioWrite<M, R>,
): UseMutationOptions<R, Error, Input<M>> {
  const { method, call, alsoInvalidate = [], unaffected, seed } = w;
  return {
    mutationKey: ["studio", method],
    mutationFn: (input: Input<M>) =>
      call(api, { ...input, idempotencyKey: newIdempotencyKey() } as Input<M> & {
        idempotencyKey: string;
      }),
    onSuccess: async (result: R) => {
      seed?.(qc, result);
      await Promise.all([
        qc.invalidateQueries({
          queryKey: studioKeys.all,
          ...(unaffected ? { predicate: (q) => !unaffected(q.queryKey, result) } : {}),
        }),
        ...alsoInvalidate.map((k) => qc.invalidateQueries({ queryKey: k })),
      ]);
    },
  };
}

function useStudioWrite<M extends keyof AcademorixClient, R>(
  method: M,
  call: (api: AcademorixClient, input: Input<M> & { idempotencyKey: string }) => Promise<R>,
  alsoInvalidate: readonly (readonly unknown[])[] = [],
) {
  return useMutation(
    studioWriteOptions(useApi(), useQueryClient(), { method, call, alsoInvalidate }),
  );
}

/**
 * Saving one board changes that board and the lists, never another board's document: the
 * Studio home holds one preview query per board, and refetching them all held the caller's
 * own onSuccess (opening the new board) until every preview had reloaded.
 */
export const saveStudioBoardOptions = (api: AcademorixClient, qc: QueryClient) =>
  studioWriteOptions(api, qc, {
    method: "saveStudioBoard",
    call: (a, i) => a.saveStudioBoard(i),
    unaffected: (key, board) => key[1] === "board" && key[2] !== board.id,
    seed: (c, board) => c.setQueryData(studioKeys.board(board.id), board),
  });

export const useSaveStudioBoard = () =>
  useMutation(saveStudioBoardOptions(useApi(), useQueryClient()));
/** Studio AI: a proposal + preview for the board on screen. Saves nothing, so no invalidation. */
export function useProposeStudioBoardChanges() {
  const api = useApi();
  return useMutation({
    mutationKey: ["studio", "proposeStudioBoardChanges"],
    mutationFn: (input: Input<"proposeStudioBoardChanges">) =>
      api.proposeStudioBoardChanges({ ...input, idempotencyKey: newIdempotencyKey() }),
  });
}
/** Studio session draft (`ai.studio.sessionDraft`): blocks + a proposal per drill. Saves nothing. */
export function useDraftStudioSession() {
  const api = useApi();
  return useMutation({
    mutationKey: ["studio", "draftStudioSession"],
    mutationFn: (input: Input<"draftStudioSession">) =>
      api.draftStudioSession({ ...input, idempotencyKey: newIdempotencyKey() }),
  });
}
export const useSaveStudioDrill = () =>
  useStudioWrite("saveStudioDrill", (api, i) => api.saveStudioDrill(i));
export const useForkStudioDrill = () =>
  useStudioWrite("forkStudioDrill", (api, i) => api.forkStudioDrill(i));
export const useSaveStudioPlan = () =>
  useStudioWrite("saveStudioPlan", (api, i) => api.saveStudioPlan(i));
export const useSaveStudioCurriculum = () =>
  useStudioWrite("saveStudioCurriculum", (api, i) => api.saveStudioCurriculum(i));
export const useArchiveStudioCurriculum = () =>
  useStudioWrite("archiveStudioCurriculum", (api, i) => api.archiveStudioCurriculum(i));
export const usePlanFromCurriculumUnit = () =>
  useStudioWrite("planFromCurriculumUnit", (api, i) => api.planFromCurriculumUnit(i));
export const useSaveStudioLineup = () =>
  useStudioWrite("saveStudioLineup", (api, i) => api.saveStudioLineup(i), [["event"], ["events"]]);
/**
 * Live Boards: report committed operation batches for the audit trail. Changes no data, so it
 * invalidates nothing (a refetch would fight the live document). Retries reuse the key.
 */
const batchReportKeys = new WeakMap<object, string>();
export const useRecordStudioBoardBatches = () => {
  const api = useApi();
  return useMutation({
    mutationKey: ["studio", "recordStudioBoardBatches"],
    // A retry gets the same variables object, so it reuses that call's key.
    mutationFn: (input: Input<"recordStudioBoardBatches">) => {
      const keyed = withIdempotencyKey({ ...input, idempotencyKey: batchReportKeys.get(input) });
      batchReportKeys.set(input, keyed.idempotencyKey);
      return api.recordStudioBoardBatches(keyed);
    },
    retry: 2,
  });
};

export const useSaveStudioFormation = () =>
  useStudioWrite("saveStudioFormation", (api, i) => api.saveStudioFormation(i));
/** Makes a prop from a clean `studio_prop_image` upload (the provider runs server-side). */
export const useCreateStudioProp = () =>
  useStudioWrite("createStudioProp", (api, i) => api.createStudioProp(i));
export const useArchiveStudioProp = () =>
  useStudioWrite("archiveStudioProp", (api, i) => api.archiveStudioProp(i));
export const useArchiveStudioItem = () =>
  useStudioWrite("archiveStudioItem", (api, i) => api.archiveStudioItem(i));
export const useAttachToSession = () =>
  useStudioWrite("attachToSession", (api, i) => api.attachToSession(i), [
    ["event"],
    ["events"],
    ["admin"],
  ]);
/** Two-tap tagging: records one event on the map. */
export const useTagMapEvent = () => useStudioWrite("tagMapEvent", (api, i) => api.tagMapEvent(i));
/** Undo (`voided: true`) / redo (`voided: false`) of a tag — the Studio operation layer's server side. */
export const useVoidMapEvent = () =>
  useStudioWrite("voidMapEvent", (api, i) => api.voidMapEvent(i));
