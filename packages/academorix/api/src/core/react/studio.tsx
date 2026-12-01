import type { Id, SportKey } from "@academorix/domain";
import {
  useMutation,
  useQueryClient,
  type QueryClient,
  type UseMutationOptions,
} from "@tanstack/react-query";

import type { AcademorixClient } from "../client";
import { withIdempotencyKey } from "../endpoint-registry";
import {
  useMyRoleFor,
  useStudioBoardsFor,
  useStudioFormationsFor,
  useStudioLineupsFor,
  useStudioPlansFor,
  useStudioSquadFor,
  useTeamEventMapFor,
} from "../generated/hooks/studio";
import { endpointKeys } from "../generated/query-keys";
import { newIdempotencyKey } from "../idempotency";
import { useApi } from "./api-context";

/*
 * Coach Studio hooks. Every key sits under "studio", so any Studio write refreshes the
 * Studio screens; attaching to a session also refreshes the Agenda reads ("event",
 * "events", "admin") that show the attachment.
 *
 * Generated (ACA-183): the reads and every write but two come from `generated/hooks/studio.ts`
 * (`pnpm gen:hooks`; resources "studio" and "studioAi" in services/endpoints.json, the "studio" domain
 * of hooks.config.json). A write adds its idempotency key and refreshes the "studio" root; the AI
 * proposal and the session draft save nothing, so their resource has no read and refreshes none. The
 * hooks that took positional arguments (a team, a sport, a session) are one-line wrappers over the
 * generated read of the same name with `For`.
 *
 * Stays here, with its reason:
 *   - `useSaveStudioBoard` (`saveStudioBoardOptions`): saving one board refreshes the lists and that
 *     board, never another board's document (a predicate over the cached keys), and puts the saved
 *     board into the cache first; a declared refresh covers a root, not a predicate.
 *   - `useRecordStudioBoardBatches`: reports Live Boards batches for the audit trail, retried twice
 *     with the same key per call (a WeakMap over the variables), and refreshes nothing.
 */

/** The board a cached `["studio", "board", { id }]` key names (the generated read's params). */
const boardIdOf = (params: unknown): unknown =>
  typeof params === "object" && params !== null && "id" in params ? params.id : params;

export const studioKeys = {
  all: ["studio"] as const,
  boards: (teamId?: string) => endpointKeys.studio.studioBoardsFor(teamId ? { teamId } : {}),
  board: (id: string) => endpointKeys.studio.studioBoard(id),
};

export {
  useArchiveStudioCurriculumMutation as useArchiveStudioCurriculum,
  useArchiveStudioItemMutation as useArchiveStudioItem,
  useArchiveStudioPropMutation as useArchiveStudioProp,
  useAthleteEventMap,
  useAttachToSessionMutation as useAttachToSession,
  useCreateStudioPropMutation as useCreateStudioProp,
  useDraftStudioSessionMutation as useDraftStudioSession,
  useForkStudioDrillMutation as useForkStudioDrill,
  useMyRoles,
  usePlanFromCurriculumUnitMutation as usePlanFromCurriculumUnit,
  useProposeStudioBoardChangesMutation as useProposeStudioBoardChanges,
  useSaveStudioCurriculumMutation as useSaveStudioCurriculum,
  useSaveStudioDrillMutation as useSaveStudioDrill,
  useSaveStudioFormationMutation as useSaveStudioFormation,
  useSaveStudioLineupMutation as useSaveStudioLineup,
  useSaveStudioPlanMutation as useSaveStudioPlan,
  useSessionStudio,
  useStudioBoard,
  useStudioCurricula,
  useStudioCurriculum,
  useStudioDrills,
  useStudioLineup,
  useStudioPlan,
  useStudioProps,
  useStudioTeams,
  useTagMapEventMutation as useTagMapEvent,
  useVoidMapEventMutation as useVoidMapEvent,
} from "../generated/hooks/studio";

export const useStudioSquad = (
  teamId: Id<"team"> | null | undefined,
  eventId?: Id<"event"> | null,
) => useStudioSquadFor(teamId ? { teamId, eventId: eventId ?? null } : null);

export const useStudioBoards = (teamId?: Id<"team">) => useStudioBoardsFor({ teamId });

export const useStudioPlans = (teamId?: Id<"team">) => useStudioPlansFor({ teamId });

export const useStudioLineups = (teamId?: Id<"team">) => useStudioLineupsFor({ teamId });

/** The academy's own formations for a sport (staff only — pass `enabled` false otherwise). */
export const useStudioFormations = (sportKey?: SportKey, enabled = true) =>
  useStudioFormationsFor({ sportKey }, enabled);

export const useMyRole = (
  id: Id<"board"> | Id<"lineup"> | null | undefined,
  athleteId?: Id<"athlete">,
) => useMyRoleFor(id ? { id, athleteId } : null);

/** Shot & event map of a team (optionally one session) — coaches and console staff. */
export const useTeamEventMap = (
  teamId: Id<"team"> | null | undefined,
  sessionId?: Id<"event"> | Id<"fixture">,
) => useTeamEventMapFor(teamId ? { teamId, sessionId } : null);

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

/**
 * Saving one board changes that board and the lists, never another board's document: the
 * Studio home holds one preview query per board, and refetching them all held the caller's
 * own onSuccess (opening the new board) until every preview had reloaded.
 */
export const saveStudioBoardOptions = (api: AcademorixClient, qc: QueryClient) =>
  studioWriteOptions(api, qc, {
    method: "saveStudioBoard",
    call: (a, i) => a.saveStudioBoard(i),
    unaffected: (key, board) => key[1] === "board" && boardIdOf(key[2]) !== board.id,
    seed: (c, board) => c.setQueryData(studioKeys.board(board.id), board),
  });

export const useSaveStudioBoard = () =>
  useMutation(saveStudioBoardOptions(useApi(), useQueryClient()));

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
