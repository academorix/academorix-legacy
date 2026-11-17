import type { RegistrationId } from "@academorix/domain";
import { useMutation, useQuery } from "@tanstack/react-query";

import { withIdempotencyKey, type EndpointSpec } from "../../endpoint-registry";
import { putWithProgress, type PutBytes } from "../../files";
import type { TrialVideoApi, TrialVideoSessionId, TrialVideoSlot } from "../../trial-video";
import type { TrialCandidateId, TrialSlotId } from "../../trials";
import { useApi } from "../api-context";
import { useEndpointMutation } from "../endpoint-hooks";

/*
 * Trial-day assessment hooks (video.trialDay). Generated (F15): the settings read and the create,
 * track, assess, delete and save-settings writes come from `generated/hooks/trial-video.ts`; the
 * file next to this one (`../trial-video.tsx`) re-exports them under the names screens import. What
 * stays here is hand-written: the two reads whose argument may be undefined (a generated read would
 * also accept null), the upload flow, the clip link and `trialVideoKeys`. Every key sits under
 * "trial-video". The screens using them sit behind the flag; the server also answers not_found to
 * anyone without registrations.review at the trial's team, so a screen hides the section on that
 * answer. Clip links are never cached (they expire after five minutes).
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
        signal?: AbortSignal;
        idempotencyKey: string;
      },
    ) => {
      const mime = input.file.type || "video/mp4";
      const up = await api.requestTrialVideoUpload({
        idempotencyKey: input.idempotencyKey,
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
      return api.trialVideoUploaded(withIdempotencyKey({ id: input.id }));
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
