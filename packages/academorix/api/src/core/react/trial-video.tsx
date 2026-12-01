import { useMutation } from "@tanstack/react-query";

import { type EndpointSpec } from "../endpoint-registry";
import { putWithProgress, UploadAbortedError, type PutBytes } from "../platform/files";
import { endpointKeys } from "../generated/query-keys";
import {
  checkMatchVideo,
  uploadVideoPartsVia,
  type VideoUploadStatus,
} from "../vision/video-upload";
import type { TrialVideoApi, TrialVideoSessionId } from "../vision/trial-video";
import { useApi } from "./api-context";
import { useEndpointMutation } from "./endpoint-hooks";

/*
 * Trial-day assessment hooks (video.trialDay). Every key sits under "trial-video". The screens
 * using them sit behind the flag; the server also answers not_found to anyone without
 * registrations.review at the trial's team, so a screen hides the section on that answer. Clip
 * links are never cached (they expire after five minutes).
 *
 * Generated (ACA-183): the three reads and the five plain writes come from
 * `generated/hooks/trial-video.ts` (`pnpm gen:hooks`; resource "trial-video" in
 * services/endpoints.json, the "trial-video" domain of hooks.config.json). A failed read is an
 * answer, so none is retried; the video page is read again every 4 s while the analysis runs
 * (`trialVideoSettling`). A write refreshes the video page, the trial board and the audit log.
 *
 * Stays here, with its reason:
 *   - `useUploadTrialVideo`: asks for the upload, sends the footage in signed parts with progress
 *     and then starts the analysis: one intent over two endpoints and a byte stream.
 *   - `usePlayTrialClip`: signs a five-minute link per press with a POST that takes no idempotency
 *     key, so it is not a registry write.
 */

export const trialVideoKeys = {
  slot: (slotId: string) => endpointKeys.trialVideo.trialVideoSlot(slotId),
  trialist: (key: { candidateId: string } | { registrationId: string }) =>
    endpointKeys.trialVideo.trialistVideo(key),
  settings: () => endpointKeys.trialVideo.trialVideoSettings(),
};

export {
  useAssessTrialVideoMutation as useAssessTrialVideo,
  useCreateTrialVideoMutation as useCreateTrialVideo,
  useDeleteTrialVideoMutation as useDeleteTrialVideo,
  useSaveTrialVideoSettingsMutation as useSaveTrialVideoSettings,
  useSetTrialTrackMutation as useSetTrialTrack,
  useTrialistVideo,
  useTrialVideoSettings,
  useTrialVideoSlot,
} from "../generated/hooks/trial-video";

/** A trial-video write refreshes the video page, the trial board and the audit log (once settled). */
const trialVideoWrite: EndpointSpec = {
  resource: "trial-video",
  op: "action",
  invalidates: ["trial-video", "trials", "audit"],
};

/**
 * Upload the trial footage: signed multipart upload (each part PUT straight to its single-use URL,
 * with progress), then `trialVideoUploaded` starts the analysis. One idempotency key per intent.
 */
export const useUploadTrialVideo = (opts: { put?: PutBytes } = {}) => {
  const put = opts.put ?? putWithProgress;
  return useEndpointMutation(
    trialVideoWrite,
    async (
      api,
      input: {
        id: TrialVideoSessionId;
        file: Blob & { name: string; type: string };
        onProgress?: (fraction: number) => void;
        onStatus?: (status: VideoUploadStatus) => void;
        signal?: AbortSignal;
        /** One key per file selection: a resume after a failure reuses it. */
        idempotencyKey: string;
      },
    ) => {
      // The same engine as a match video: parallel parts, retry, fresh links under the same key.
      const mime = checkMatchVideo(input.file);
      await uploadVideoPartsVia(
        () =>
          api.requestTrialVideoUpload({
            idempotencyKey: input.idempotencyKey,
            id: input.id,
            name: input.file.name,
            mime,
            sizeBytes: input.file.size,
          }),
        input,
        mime,
        { put },
      );
      if (input.signal?.aborted) throw new UploadAbortedError();
      return api.trialVideoUploaded({
        idempotencyKey: `${input.idempotencyKey}.uploaded`,
        id: input.id,
      });
    },
  );
};

/** A five-minute signed link per press (not cached: it expires). */
export const usePlayTrialClip = () => {
  const api = useApi();
  return useMutation({
    mutationFn: (id: Parameters<TrialVideoApi["playTrialClip"]>[0]) => api.playTrialClip(id),
  });
};
