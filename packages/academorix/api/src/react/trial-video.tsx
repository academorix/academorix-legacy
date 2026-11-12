import type { RegistrationId } from "@academorix/domain";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";

import { putWithProgress, type PutBytes } from "../files";
import { newIdempotencyKey } from "../idempotency";
import type { TrialVideoApi, TrialVideoSessionId, TrialVideoSlot } from "../trial-video";
import type { TrialCandidateId, TrialSlotId } from "../trials";
import { useApi } from "./api-context";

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

const refresh = (qc: QueryClient) =>
  Promise.all(
    ["trial-video", "trials", "audit"].map((r) => qc.invalidateQueries({ queryKey: [r] })),
  );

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

type Keyed<T> = Omit<T, "idempotencyKey"> & { idempotencyKey?: string };
type Input<K extends keyof TrialVideoApi> = Parameters<TrialVideoApi[K]>[0];

function useTrialVideoWrite<
  K extends
    | "createTrialVideo"
    | "setTrialTrack"
    | "assessTrialVideo"
    | "deleteTrialVideo"
    | "saveTrialVideoSettings",
>(method: K) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Keyed<Input<K>>) =>
      (api[method] as (a: Input<K>) => ReturnType<TrialVideoApi[K]>)({
        ...input,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      } as Input<K>) as Promise<Awaited<ReturnType<TrialVideoApi[K]>>>,
    onSettled: () => refresh(qc),
  });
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
  const api = useApi();
  const qc = useQueryClient();
  const put = opts.put ?? putWithProgress;
  return useMutation({
    mutationFn: async (input: {
      id: TrialVideoSessionId;
      file: Blob & { name: string; type: string };
      onProgress?: (fraction: number) => void;
      signal?: AbortSignal;
    }) => {
      const mime = input.file.type || "video/mp4";
      const up = await api.requestTrialVideoUpload({
        idempotencyKey: newIdempotencyKey(),
        id: input.id,
        name: input.file.name,
        mime,
        sizeBytes: input.file.size,
      });
      let sent = 0;
      for (const p of up.parts) {
        const start = (p.partNumber - 1) * up.partSize;
        await put(p.url, input.file.slice(start, start + p.sizeBytes), mime, {
          signal: input.signal,
          onProgress: (f) => input.onProgress?.((sent + f * p.sizeBytes) / input.file.size),
        });
        sent += p.sizeBytes;
      }
      return api.trialVideoUploaded({ idempotencyKey: newIdempotencyKey(), id: input.id });
    },
    onSettled: () => refresh(qc),
  });
};

/** A five-minute signed link per press (not cached: it expires). */
export const usePlayTrialClip = () => {
  const api = useApi();
  return useMutation({
    mutationFn: (id: Parameters<TrialVideoApi["playTrialClip"]>[0]) => api.playTrialClip(id),
  });
};
