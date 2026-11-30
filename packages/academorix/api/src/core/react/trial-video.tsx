import type { RegistrationId } from "@academorix/domain";
import { useMutation, useQuery } from "@tanstack/react-query";

import { type EndpointSpec } from "../endpoint-registry";
import { putWithProgress, UploadAbortedError, type PutBytes } from "../platform/files";
import {
  checkMatchVideo,
  uploadVideoPartsVia,
  type VideoUploadStatus,
} from "../vision/video-upload";
import type { TrialVideoApi, TrialVideoSessionId, TrialVideoSlot } from "../vision/trial-video";
import type { TrialCandidateId, TrialSlotId } from "../academy/trials";
import { useApi } from "./api-context";
import { useEndpointMutation } from "./endpoint-hooks";

/*
 * Trial-day assessment hooks (video.trialDay). Every key sits under "trial-video". The screens
 * using them sit behind the flag; the server also answers not_found to anyone without
 * registrations.review at the trial's team, so a screen hides the section on that answer. Clip
 * links are never cached (they expire after five minutes).
 */

export const trialVideoKeys = {
  slot: (slotId: string) => ["trial-video", "slot", slotId] as const,
  trialist: (key: string) => ["trial-video", "trialist", key] as const,
  settings: () => ["trial-video", "settings"] as const,
};

/** A trial-video write refreshes the video page, the trial board and the audit log (once settled). */
const trialVideoWrite: EndpointSpec = {
  resource: "trial-video",
  op: "action",
  invalidates: ["trial-video", "trials", "audit"],
};

/** Still being analysed: poll until it settles. */
const settling = (s: TrialVideoSlot | undefined) => s?.session?.status === "analysing";

/** A trial session's video page (session, tracks, every trialist's clips and stats). */
export const useTrialVideoSlot = (slotId: TrialSlotId | undefined, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: trialVideoKeys.slot(slotId ?? ""),
    queryFn: () => api.trialVideoSlot(slotId!),
    enabled: enabled && !!slotId,
    retry: false,
    refetchInterval: (q) => (settling(q.state.data) ? 4000 : false),
  });
};

/** One trialist's clips and stats, next to the coach's outcome (by candidate or registration). */
export const useTrialistVideo = (
  key: { candidateId: TrialCandidateId } | { registrationId: RegistrationId } | undefined,
  enabled = true,
) => {
  const api = useApi();
  const k = key ? ("candidateId" in key ? key.candidateId : key.registrationId) : "";
  return useQuery({
    queryKey: trialVideoKeys.trialist(k),
    queryFn: () => api.trialistVideo(key!),
    enabled: enabled && !!key,
    retry: false,
  });
};

export const useTrialVideoSettings = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: trialVideoKeys.settings(),
    queryFn: () => api.trialVideoSettings(),
    enabled,
    retry: false,
  });
};

type Input<K extends keyof TrialVideoApi> = Parameters<TrialVideoApi[K]>[0];

/** Idempotency key added by the runtime; reuse `idempotencyKey` to retry one intent. */
function useTrialVideoWrite<
  K extends
    | "createTrialVideo"
    | "setTrialTrack"
    | "assessTrialVideo"
    | "deleteTrialVideo"
    | "saveTrialVideoSettings",
>(method: K) {
  return useEndpointMutation(
    trialVideoWrite,
    (api, input: Input<K>) =>
      (api[method] as (a: Input<K>) => ReturnType<TrialVideoApi[K]>)(input) as Promise<
        Awaited<ReturnType<TrialVideoApi[K]>>
      >,
  );
}

export const useCreateTrialVideo = () => useTrialVideoWrite("createTrialVideo");
export const useSetTrialTrack = () => useTrialVideoWrite("setTrialTrack");
export const useAssessTrialVideo = () => useTrialVideoWrite("assessTrialVideo");
export const useDeleteTrialVideo = () => useTrialVideoWrite("deleteTrialVideo");
export const useSaveTrialVideoSettings = () => useTrialVideoWrite("saveTrialVideoSettings");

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
