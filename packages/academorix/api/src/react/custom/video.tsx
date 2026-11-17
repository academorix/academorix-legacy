import type { Id } from "@academorix/domain";
import { useQuery } from "@tanstack/react-query";

import { withIdempotencyKey, type EndpointSpec } from "../../endpoint-registry";
import { putWithProgress, type PutBytes } from "../../files";
import type { VideoMatchView } from "../../video";
import { useApi } from "../api-context";
import { useEndpointMutation } from "../endpoint-hooks";

/*
 * Video analysis hooks (phase 5a, ADR 0041). Generated (F15): the jobs read and the create, track
 * identity, approve, delete, calibration and open-in-Studio writes come from
 * `generated/hooks/video.ts`; the file next to this one (`../video.tsx`) re-exports them under the
 * names screens import. What stays here is hand-written: the reads whose argument may be undefined
 * (a generated read would also accept null), the moment read (it rounds the time), the upload flow
 * and `videoKeys`. Every key sits under "video". The screens using them
 * sit behind `video.analysis` (the server answers not_found while it is off). An approval also
 * refreshes development reads (new metric readings and card suggestions).
 */

export const videoKeys = {
  matches: (fixtureId: string) => ["video", "matches", fixtureId] as const,
  match: (id: string) => ["video", "match", id] as const,
  identities: (id: string) => ["video", "identities", id] as const,
  summary: (fixtureId: string) => ["video", "summary", fixtureId] as const,
  calibration: (id: string) => ["video", "calibration", id] as const,
  moment: (id: string, tMs: number) => ["video", "moment", id, tMs] as const,
  jobs: () => ["video", "jobs"] as const,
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
 * Upload a recorded match: signed multipart upload (each part PUT straight to its single-use URL,
 * with progress), then `matchUploaded` starts the analysis. One idempotency key per intent.
 */
export const useUploadMatchVideo = (opts: { put?: PutBytes } = {}) => {
  const put = opts.put ?? putWithProgress;
  return useEndpointMutation(
    videoWrite(),
    async (
      api,
      input: {
        id: Id<"videoMatch">;
        file: Blob & { name: string; type: string };
        onProgress?: (fraction: number) => void;
        signal?: AbortSignal;
        idempotencyKey: string;
      },
    ) => {
      const mime = input.file.type || "video/mp4";
      const up = await api.requestMatchUpload({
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
      return api.matchUploaded(withIdempotencyKey({ id: input.id }));
    },
  );
};
