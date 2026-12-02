import type { Id } from "@academorix/domain";
import { skipToken, useMutation, useQuery } from "@tanstack/react-query";

import type { EndpointSpec } from "../endpoint-registry";
import type { PutBytes } from "../platform/files";
import type { VideoAnalysisApi } from "../vision/video";
import { endpointKeys } from "../generated/query-keys";
import { useMatchMomentAt, useVideoOperatorRunsFor } from "../generated/hooks/video";
import { uploadMatchVideo, type VideoUploadStatus } from "../vision/video-upload";
import { useApi } from "./api-context";
import { useEndpointMutation } from "./endpoint-hooks";

/*
 * Video analysis hooks (phase 5a, ADR 0041). Every key sits under "video". The screens using them
 * sit behind `video.analysis` (the server answers not_found while it is off). An approval also
 * refreshes development reads (new metric readings and card suggestions).
 *
 * Generated (ACA-183): the nine reads and the twelve plain writes come from
 * `generated/hooks/video.ts` (`pnpm gen:hooks`; resource "video" in services/endpoints.json, the
 * "video" domain of hooks.config.json). A match is read again every 3 s while its job runs
 * (`videoMatchProcessing`); a write refreshes "video", an approval also the athlete and
 * development reads, and opening a moment in Studio the Studio lists. `useVideoOperatorRuns` and
 * `useMatchMoment` keep the arguments screens pass (a day count; an id and a time in ms rounded to
 * the second) behind a one-line wrapper over the generated read.
 *
 * Stays here, with its reason: `useUploadMatchVideo` sends the recording in signed parts with
 * progress and retries, then starts the analysis: one intent over several endpoints and a byte stream.
 * The match-data, analytics, search and library reads and the periods, tags, playlists and
 * recompute writes (behind `video.analysis.matchData` / `video.analysis.dataPlatform`) have no
 * registry rows yet: they came after ACA-183's video move.
 */

export const videoKeys = {
  matches: (fixtureId: string) => endpointKeys.video.videoMatches(fixtureId),
  match: (id: string) => endpointKeys.video.videoMatch(id),
  identities: (id: string) => endpointKeys.video.matchIdentities(id),
  events: (id: string) => endpointKeys.video.videoEvents(id),
  matchData: (id: string) => ["video", "match-data", id] as const,
  analytics: (id: string) => ["video", "analytics", id] as const,
  teamAnalytics: (teamId: string, season: string) =>
    ["video", "team-analytics", teamId, season] as const,
  athleteAnalytics: (athleteId: string, teamId: string, season: string, matchId: string) =>
    ["video", "athlete-analytics", athleteId, teamId, season, matchId] as const,
  search: (teamId: string, q: string, matchId: string, athleteId: string) =>
    ["video", "search", teamId, q, matchId, athleteId] as const,
  library: (id: string) => ["video", "library", id] as const,
  operatorRuns: (days: number) => endpointKeys.video.videoOperatorRunsFor({ days }),
  summary: (fixtureId: string) => endpointKeys.video.videoSummary(fixtureId),
  calibration: (id: string) => endpointKeys.video.matchCalibration(id),
  moment: (id: string, tMs: number) => endpointKeys.video.matchMomentAt({ id, tMs }),
  jobs: () => endpointKeys.video.myVideoJobs(),
  passMap: (id: string, fromMs: number | null, toMs: number | null) =>
    ["video", "pass-map", id, fromMs, toMs] as const,
  matchNote: (id: string) => ["video", "match-note", id] as const,
};

export {
  useAddVideoEventMutation as useAddVideoEvent,
  useApproveMatchMutation as useApproveMatch,
  useCancelMatchAnalysisMutation as useCancelMatchAnalysis,
  useCreateVideoMatchMutation as useCreateVideoMatch,
  useDeleteVideoMatchMutation as useDeleteVideoMatch,
  useMatchCalibration,
  useMatchIdentities,
  useMyVideoJobs,
  useOpenMomentInStudioMutation as useOpenMomentInStudio,
  useRemoveVideoEventMutation as useRemoveVideoEvent,
  useRestoreVideoEventMutation as useRestoreVideoEvent,
  useRetryMatchAnalysisMutation as useRetryMatchAnalysis,
  useSetMatchCalibrationMutation as useSetMatchCalibration,
  useSetTrackIdentityMutation as useSetTrackIdentity,
  useUpdateVideoEventMutation as useUpdateVideoEvent,
  useVideoEvents,
  useVideoMatch,
  useVideoMatches,
  useVideoSummary,
} from "../generated/hooks/video";

/** Platform operators: video runs per academy, failures by code and GPU seconds (Ops app). */
export const useVideoOperatorRuns = (days = 30, enabled = true) =>
  useVideoOperatorRunsFor({ days }, enabled);

/**
 * Periods, per-player numbers per period, us against them and the pass network of a match (screens
 * behind `video.analysis.matchData`: the server answers not_found while it is off).
 */
export const useVideoMatchData = (id: Id<"videoMatch"> | undefined, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: videoKeys.matchData(id ?? ""),
    queryFn: id ? () => api.videoMatchData(id) : skipToken,
    enabled: enabled && !!id,
    retry: false,
  });
};

/** A match's coach tags, tagged moments and playlists, and the sport's suggested tags (`video.analysis.matchData`). */
export const useVideoLibrary = (id: Id<"videoMatch"> | undefined, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: videoKeys.library(id ?? ""),
    queryFn: id ? () => api.videoLibrary(id) : skipToken,
    enabled: enabled && !!id,
    retry: false,
  });
};

/**
 * A match's windows, edges, network numbers and tracking file state (screens behind
 * `video.analysis.dataPlatform`: the server answers not_found while it is off).
 */
export const useVideoMatchAnalytics = (id: Id<"videoMatch"> | undefined, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: videoKeys.analytics(id ?? ""),
    queryFn: id ? () => api.videoMatchAnalytics(id) : skipToken,
    enabled: enabled && !!id,
    retry: false,
  });
};

/** A team's season from the aggregates (`video.analysis.dataPlatform`). */
export const useVideoTeamAnalytics = (
  teamId: Id<"team"> | undefined,
  season?: string,
  enabled = true,
) => {
  const api = useApi();
  return useQuery({
    queryKey: videoKeys.teamAnalytics(teamId ?? "", season ?? ""),
    queryFn: teamId
      ? () => api.videoTeamAnalytics({ teamId, ...(season ? { season } : {}) })
      : skipToken,
    enabled: enabled && !!teamId,
    retry: false,
  });
};

/** A consented player's season in one team, or one match's periods and windows (`matchId`). */
export const useVideoAthleteAnalytics = (
  input:
    | { athleteId: Id<"athlete">; teamId: Id<"team">; season?: string; matchId?: Id<"videoMatch"> }
    | undefined,
  enabled = true,
) => {
  const api = useApi();
  return useQuery({
    queryKey: videoKeys.athleteAnalytics(
      input?.athleteId ?? "",
      input?.teamId ?? "",
      input?.season ?? "",
      input?.matchId ?? "",
    ),
    queryFn: input ? () => api.videoAthleteAnalytics(input) : skipToken,
    enabled: enabled && !!input,
    retry: false,
  });
};

/** Moments found by text; each result cites its match and window (`video.analysis.dataPlatform`). */
export const useVideoSearch = (
  input:
    | { teamId: Id<"team">; q: string; matchId?: Id<"videoMatch">; athleteId?: Id<"athlete"> }
    | undefined,
  enabled = true,
) => {
  const api = useApi();
  const q = input?.q.trim() ?? "";
  return useQuery({
    queryKey: videoKeys.search(
      input?.teamId ?? "",
      q,
      input?.matchId ?? "",
      input?.athleteId ?? "",
    ),
    queryFn: input && q ? () => api.searchVideoMoments({ ...input, q }) : skipToken,
    enabled: enabled && !!input && q.length > 0,
    retry: false,
  });
};

/**
 * Who is where at a moment of the match (screens behind `video.studioMoment`). `tMs` is rounded
 * to the second so scrubbing does not fetch every frame.
 */
export const useMatchMoment = (
  id: Id<"videoMatch"> | undefined,
  tMs: number | null,
  enabled = true,
) => {
  const at = tMs === null ? -1 : Math.max(0, Math.round(tMs / 1000) * 1000);
  return useMatchMomentAt(id && at >= 0 ? { id, tMs: at } : null, enabled);
};

/**
 * The pass map, patterns and quadrant chart of an analysed match (screens behind `video.passMap`;
 * the team's coach). `range` narrows it to a spell of the match. Every video write refreshes it, so
 * a correction on the review timeline shows at once.
 */
export const useVideoPassMap = (
  id: Id<"videoMatch"> | undefined,
  range: { fromMs?: number; toMs?: number } = {},
  enabled = true,
) => {
  const api = useApi();
  const fromMs = range.fromMs ?? null;
  const toMs = range.toMs ?? null;
  return useQuery({
    queryKey: videoKeys.passMap(id ?? "", fromMs, toMs),
    queryFn: () => {
      if (!id) throw new Error("A pass map needs a match");
      return api.videoPassMap({
        id,
        ...(fromMs === null ? {} : { fromMs }),
        ...(toMs === null ? {} : { toMs }),
      });
    },
    enabled: enabled && !!id,
    placeholderData: (prev) => prev,
    retry: false,
  });
};

/** The match's spoken note, or none (screens behind `video.matchNote`; staff only). */
export const useVideoMatchNote = (id: Id<"videoMatch"> | undefined, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: videoKeys.matchNote(id ?? ""),
    queryFn: () => {
      if (!id) throw new Error("A note needs a match");
      return api.videoMatchNote(id);
    },
    enabled: enabled && !!id,
    retry: false,
  });
};

/** A five-minute signed link per press (not cached: it expires and every opening is audited). */
export const usePlayVideoMatchNote = () => {
  const api = useApi();
  return useMutation({ mutationFn: (id: Id<"videoMatch">) => api.playVideoMatchNote(id) });
};

/** A video write: refreshes every "video" read, and the given roots too (once settled). */
const videoWrite = (...roots: string[]): EndpointSpec => ({
  resource: "video",
  op: "action",
  invalidates: ["video", ...roots],
});

// --- writes the registry has no rows for yet (they came after ACA-183's video move) ---------------
// The idempotency key is added by the runtime; reuse `idempotencyKey` to retry one intent.
type Input<K extends keyof VideoAnalysisApi> = Parameters<VideoAnalysisApi[K]>[0];

function useVideoWrite<
  K extends
    | "setMatchPeriods"
    | "createVideoTag"
    | "addVideoTagMark"
    | "removeVideoTagMark"
    | "createVideoPlaylist"
    | "updateVideoPlaylist"
    | "deleteVideoPlaylist"
    | "recomputeVideoMatch"
    | "setVideoMatchNote"
    | "removeVideoMatchNote",
>(method: K, roots: readonly string[] = []) {
  return useEndpointMutation(
    videoWrite(...roots),
    (api, input: Input<K>) =>
      (api[method] as (a: Input<K>) => ReturnType<VideoAnalysisApi[K]>)(input) as Promise<
        Awaited<ReturnType<VideoAnalysisApi[K]>>
      >,
  );
}

/** "Work the numbers out again" from the match's tracking file (a new metric, the new periods). */
export const useRecomputeVideoMatch = () => useVideoWrite("recomputeVideoMatch");
/** A coach marks the periods (review only); the per-period numbers wait for a new analysis. */
export const useSetMatchPeriods = () => useVideoWrite("setMatchPeriods");
/** Coach tags and playlists (`video.analysis.matchData`). */
export const useCreateVideoTag = () => useVideoWrite("createVideoTag");
export const useAddVideoTagMark = () => useVideoWrite("addVideoTagMark");
export const useRemoveVideoTagMark = () => useVideoWrite("removeVideoTagMark");
export const useCreateVideoPlaylist = () => useVideoWrite("createVideoPlaylist");
export const useUpdateVideoPlaylist = () => useVideoWrite("updateVideoPlaylist");
export const useDeleteVideoPlaylist = () => useVideoWrite("deleteVideoPlaylist");
/**
 * Keep a recording (uploaded with the files purpose `match_note`) as the match's spoken note, or
 * take the note away. Staff only (`video.matchNote`).
 */
export const useSetVideoMatchNote = () => useVideoWrite("setVideoMatchNote");
export const useRemoveVideoMatchNote = () => useVideoWrite("removeVideoMatchNote");

/**
 * Upload a recorded match (engine: `../vision/video-upload.ts`): signed multipart upload, 3 parts at a
 * time with retry and fresh links when they lapse, then `matchUploaded` starts the analysis. Pass
 * the SAME `idempotencyKey` for every try of one file selection: a retry after a failure resumes
 * (the server signs only the parts still missing). A wrong type or size is refused before any
 * request (`VideoUploadRefusal`).
 */
export const useUploadMatchVideo = (opts: { put?: PutBytes } = {}) =>
  useEndpointMutation(
    videoWrite(),
    (
      api,
      input: {
        id: Id<"videoMatch">;
        file: Blob & { name: string; type: string };
        onProgress?: (fraction: number) => void;
        onStatus?: (status: VideoUploadStatus) => void;
        signal?: AbortSignal;
        idempotencyKey: string;
      },
    ) => uploadMatchVideo(api, input, { put: opts.put }),
  );
