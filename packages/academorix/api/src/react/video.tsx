import type { Id } from "@academorix/domain";

import type { EndpointSpec } from "../endpoint-registry";
import type { PutBytes } from "../files";
import { endpointKeys } from "../generated/query-keys";
import { useMatchMomentAt, useVideoOperatorRunsFor } from "../generated/hooks/video";
import { uploadMatchVideo, type VideoUploadStatus } from "../video-upload";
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
 */

export const videoKeys = {
  matches: (fixtureId: string) => endpointKeys.video.videoMatches(fixtureId),
  match: (id: string) => endpointKeys.video.videoMatch(id),
  identities: (id: string) => endpointKeys.video.matchIdentities(id),
  events: (id: string) => endpointKeys.video.videoEvents(id),
  operatorRuns: (days: number) => endpointKeys.video.videoOperatorRunsFor({ days }),
  summary: (fixtureId: string) => endpointKeys.video.videoSummary(fixtureId),
  calibration: (id: string) => endpointKeys.video.matchCalibration(id),
  moment: (id: string, tMs: number) => endpointKeys.video.matchMomentAt({ id, tMs }),
  jobs: () => endpointKeys.video.myVideoJobs(),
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

/** A video write: refreshes every "video" read, and the given roots too (once settled). */
const videoWrite = (...roots: string[]): EndpointSpec => ({
  resource: "video",
  op: "action",
  invalidates: ["video", ...roots],
});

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
