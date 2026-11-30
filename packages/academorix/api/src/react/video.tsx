import type { Id } from "@academorix/domain";
import { useMutation, useQuery } from "@tanstack/react-query";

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
  operatorRuns: (days: number) => ["video", "operator-runs", days] as const,
  summary: (fixtureId: string) => ["video", "summary", fixtureId] as const,
  calibration: (id: string) => ["video", "calibration", id] as const,
  moment: (id: string, tMs: number) => ["video", "moment", id, tMs] as const,
  passMap: (id: string, fromMs: number | null, toMs: number | null) =>
    ["video", "pass-map", id, fromMs, toMs] as const,
  matchNote: (id: string) => ["video", "match-note", id] as const,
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
    | "openMomentInStudio"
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

export const useCreateVideoMatch = () => useVideoWrite("createVideoMatch");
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
/** "Open this moment in Coach Studio": a new board for the team (also refreshes Studio's lists). */
export const useOpenMomentInStudio = () => useVideoWrite("openMomentInStudio", ["studio"]);
/**
 * Keep a recording (uploaded with the files purpose `match_note`) as the match's spoken note, or
 * take the note away. Staff only (`video.matchNote`).
 */
export const useSetVideoMatchNote = () => useVideoWrite("setVideoMatchNote");
export const useRemoveVideoMatchNote = () => useVideoWrite("removeVideoMatchNote");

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
