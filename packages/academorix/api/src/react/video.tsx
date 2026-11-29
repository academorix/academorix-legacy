import type { Id } from "@academorix/domain";
import { skipToken, useQuery } from "@tanstack/react-query";

import type { EndpointSpec } from "../endpoint-registry";
import type { PutBytes } from "../files";
import type { VideoAnalysisApi, VideoMatchView } from "../video";
import { uploadMatchVideo, type VideoUploadStatus } from "../video-upload";
import { useApi } from "./api-context";
import { useEndpointMutation } from "./endpoint-hooks";

/*
 * Video analysis hooks (phase 5a, ADR 0041). Every key sits under "video". The screens using them
 * sit behind `video.analysis` (the server answers not_found while it is off). An approval also
 * refreshes development reads (new metric readings and card suggestions).
 */

export const videoKeys = {
  matches: (fixtureId: string) => ["video", "matches", fixtureId] as const,
  match: (id: string) => ["video", "match", id] as const,
  identities: (id: string) => ["video", "identities", id] as const,
  events: (id: string) => ["video", "events", id] as const,
  matchData: (id: string) => ["video", "match-data", id] as const,
  analytics: (id: string) => ["video", "analytics", id] as const,
  teamAnalytics: (teamId: string, season: string) =>
    ["video", "team-analytics", teamId, season] as const,
  athleteAnalytics: (athleteId: string, teamId: string, season: string, matchId: string) =>
    ["video", "athlete-analytics", athleteId, teamId, season, matchId] as const,
  search: (teamId: string, q: string, matchId: string, athleteId: string) =>
    ["video", "search", teamId, q, matchId, athleteId] as const,
  library: (id: string) => ["video", "library", id] as const,
  operatorRuns: (days: number) => ["video", "operator-runs", days] as const,
  summary: (fixtureId: string) => ["video", "summary", fixtureId] as const,
  calibration: (id: string) => ["video", "calibration", id] as const,
  moment: (id: string, tMs: number) => ["video", "moment", id, tMs] as const,
  jobs: () => ["video", "jobs"] as const,
};

/** The video work the caller started (the Activity panel's "Jobs" tab); off → not_found. */
export const useMyVideoJobs = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: videoKeys.jobs(),
    queryFn: () => api.myVideoJobs(),
    enabled,
    retry: false,
  });
};

/** A video write: refreshes every "video" read, and the given roots too (once settled). */
const videoWrite = (...roots: string[]): EndpointSpec => ({
  resource: "video",
  op: "action",
  invalidates: ["video", ...roots],
});

/** Still being analysed: poll the match until the job settles. */
const settling = (m: VideoMatchView | undefined) => m?.status === "processing";

// --- reads ---------------------------------------------------------------------------
export const useVideoMatches = (fixtureId: Id<"fixture"> | undefined, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: videoKeys.matches(fixtureId ?? ""),
    queryFn: () => api.videoMatches(fixtureId!),
    enabled: enabled && !!fixtureId,
  });
};

export const useVideoMatch = (id: Id<"videoMatch"> | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: videoKeys.match(id ?? ""),
    queryFn: () => api.videoMatch(id!),
    enabled: !!id,
    refetchInterval: (q) => (settling(q.state.data) ? 3000 : false),
  });
};

export const useMatchIdentities = (id: Id<"videoMatch"> | undefined, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: videoKeys.identities(id ?? ""),
    queryFn: () => api.matchIdentities(id!),
    enabled: enabled && !!id,
  });
};

/** Platform operators: video runs per academy, failures by code and GPU seconds (Ops app). */
export const useVideoOperatorRuns = (days = 30, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: videoKeys.operatorRuns(days),
    queryFn: () => api.videoOperatorRuns({ days }),
    enabled,
    refetchInterval: 60_000,
  });
};

/** The review timeline: a match's events and the tracks they may name. */
export const useVideoEvents = (id: Id<"videoMatch"> | undefined, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: videoKeys.events(id ?? ""),
    queryFn: () => api.videoEvents(id!),
    enabled: enabled && !!id,
  });
};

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

/** Approved numbers for the caller's persona (own child; adult athlete self; the coach's team). */
export const useVideoSummary = (fixtureId: Id<"fixture"> | undefined, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: videoKeys.summary(fixtureId ?? ""),
    queryFn: () => api.videoSummary(fixtureId!),
    enabled: enabled && !!fixtureId,
  });
};

/** The match venue's pitch calibration (screens behind `video.analysis.calibration`). */
export const useMatchCalibration = (id: Id<"videoMatch"> | undefined, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: videoKeys.calibration(id ?? ""),
    queryFn: () => api.matchCalibration(id!),
    enabled: enabled && !!id,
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
  const api = useApi();
  const at = tMs === null ? -1 : Math.max(0, Math.round(tMs / 1000) * 1000);
  return useQuery({
    queryKey: videoKeys.moment(id ?? "", at),
    queryFn: () => api.matchMoment({ id: id!, tMs: at }),
    enabled: enabled && !!id && at >= 0,
    placeholderData: (prev) => prev,
  });
};

// --- writes (idempotency key added by the runtime; reuse `idempotencyKey` to retry one intent) ---
type Input<K extends keyof VideoAnalysisApi> = Parameters<VideoAnalysisApi[K]>[0];

function useVideoWrite<
  K extends
    | "createVideoMatch"
    | "setTrackIdentity"
    | "approveMatch"
    | "retryMatchAnalysis"
    | "cancelMatchAnalysis"
    | "addVideoEvent"
    | "updateVideoEvent"
    | "removeVideoEvent"
    | "restoreVideoEvent"
    | "deleteVideoMatch"
    | "setMatchCalibration"
    | "setMatchPeriods"
    | "createVideoTag"
    | "addVideoTagMark"
    | "removeVideoTagMark"
    | "createVideoPlaylist"
    | "updateVideoPlaylist"
    | "deleteVideoPlaylist"
    | "recomputeVideoMatch"
    | "openMomentInStudio",
>(method: K, roots: readonly string[] = []) {
  return useEndpointMutation(
    videoWrite(...roots),
    (api, input: Input<K>) =>
      (api[method] as (a: Input<K>) => ReturnType<VideoAnalysisApi[K]>)(input) as Promise<
        Awaited<ReturnType<VideoAnalysisApi[K]>>
      >,
  );
}

export const useCreateVideoMatch = () => useVideoWrite("createVideoMatch");
/** "Work the numbers out again" from the match's tracking file (a new metric, the new periods). */
export const useRecomputeVideoMatch = () => useVideoWrite("recomputeVideoMatch");
export const useSetTrackIdentity = () => useVideoWrite("setTrackIdentity");
/** "Review and share": also refreshes development (readings, card suggestions). */
export const useApproveMatch = () => useVideoWrite("approveMatch", ["athlete", "development"]);
/** "Cancel this run" while an analysis is running. */
export const useCancelMatchAnalysis = () => useVideoWrite("cancelMatchAnalysis");
/** Timeline edits (review only): add, correct and remove an event. */
export const useAddVideoEvent = () => useVideoWrite("addVideoEvent");
export const useUpdateVideoEvent = () => useVideoWrite("updateVideoEvent");
export const useRemoveVideoEvent = () => useVideoWrite("removeVideoEvent");
export const useRestoreVideoEvent = () => useVideoWrite("restoreVideoEvent");
/** "Try again" on a failed analysis. */
export const useRetryMatchAnalysis = () => useVideoWrite("retryMatchAnalysis");
export const useDeleteVideoMatch = () => useVideoWrite("deleteVideoMatch");
/** Save the venue's calibration (later analyses at that venue use it). */
export const useSetMatchCalibration = () => useVideoWrite("setMatchCalibration");
/** A coach marks the periods (review only); the per-period numbers wait for a new analysis. */
export const useSetMatchPeriods = () => useVideoWrite("setMatchPeriods");
/** Coach tags and playlists (`video.analysis.matchData`). */
export const useCreateVideoTag = () => useVideoWrite("createVideoTag");
export const useAddVideoTagMark = () => useVideoWrite("addVideoTagMark");
export const useRemoveVideoTagMark = () => useVideoWrite("removeVideoTagMark");
export const useCreateVideoPlaylist = () => useVideoWrite("createVideoPlaylist");
export const useUpdateVideoPlaylist = () => useVideoWrite("updateVideoPlaylist");
export const useDeleteVideoPlaylist = () => useVideoWrite("deleteVideoPlaylist");
/** "Open this moment in Coach Studio": a new board for the team (also refreshes Studio's lists). */
export const useOpenMomentInStudio = () => useVideoWrite("openMomentInStudio", ["studio"]);

/**
 * Upload a recorded match (engine: `../video-upload.ts`): signed multipart upload, 3 parts at a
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
