/**
 * Trial-day assessment routes (video.trialDay; services/academorix/coaching/video-analysis trial-day-api.ts).
 * Every endpoint is not_found while the flag is off or for anyone without registrations.review at
 * the trial's team, so screens behind the flag hide on that answer. Never a tenant or scope.
 */
import type { AcademorixClient } from "../client";
import type {
  TrialAssessCut,
  TrialClipPlay,
  TrialistLookup,
  TrialVideoSession,
  TrialVideoSettings,
  TrialVideoSlot,
} from "../vision/trial-video";
import type { VideoUploadStart } from "../vision/video";
import type { HttpRoute } from "./routes";

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

export const TRIAL_VIDEO_ROUTES: { [K in keyof AcademorixClient]?: HttpRoute<K> } = {
  trialVideoSlot: {
    service: "video-analysis",
    endpoint: "GET /video/trials/slots/:slotId",
    impl: (c) => (slotId) => wire<TrialVideoSlot>(c.enc.video_analysis.trialVideoSlot(slotId)),
  },
  createTrialVideo: {
    service: "video-analysis",
    endpoint: "POST /video/trials/slots/:slotId/session",
    impl: (c) => (i) =>
      wire<TrialVideoSession>(
        c.enc.video_analysis.createTrialVideo(i.slotId, { idempotencyKey: i.idempotencyKey }),
      ),
  },
  requestTrialVideoUpload: {
    service: "video-analysis",
    endpoint: "POST /video/trials/sessions/:id/upload",
    impl: (c) => (i) =>
      wire<VideoUploadStart>(
        c.enc.video_analysis.requestTrialVideoUpload(i.id, {
          idempotencyKey: i.idempotencyKey,
          name: i.name,
          mime: i.mime,
          sizeBytes: i.sizeBytes,
        }),
      ),
  },
  trialVideoUploaded: {
    service: "video-analysis",
    endpoint: "POST /video/trials/sessions/:id/uploaded",
    impl: (c) => (i) =>
      wire<TrialVideoSession>(
        c.enc.video_analysis.trialVideoUploaded(i.id, { idempotencyKey: i.idempotencyKey }),
      ),
  },
  setTrialTrack: {
    service: "video-analysis",
    endpoint: "PUT /video/trials/sessions/:id/tracks/:trackId",
    impl: (c) => (i) =>
      wire<TrialVideoSlot>(
        c.enc.video_analysis.setTrialTrack(i.id, i.trackId, {
          idempotencyKey: i.idempotencyKey,
          candidateId: i.candidateId,
        }),
      ),
  },
  assessTrialVideo: {
    service: "video-analysis",
    endpoint: "POST /video/trials/sessions/:id/assess",
    impl: (c) => (i) =>
      wire<TrialAssessCut>(
        c.enc.video_analysis.assessTrialVideo(i.id, { idempotencyKey: i.idempotencyKey }),
      ),
  },
  deleteTrialVideo: {
    service: "video-analysis",
    endpoint: "DELETE /video/trials/sessions/:id",
    impl: (c) => (i) =>
      wire<{ ok: boolean }>(
        c.enc.video_analysis.deleteTrialVideo(i.id, { idempotencyKey: i.idempotencyKey }),
      ),
  },
  trialistVideo: {
    service: "video-analysis",
    endpoint: "GET /video/trials/trialist",
    impl: (c) => (i) =>
      wire<TrialistLookup>(
        c.enc.video_analysis.trialistVideo(
          "candidateId" in i
            ? { candidateId: i.candidateId }
            : { registrationId: i.registrationId },
        ),
      ),
  },
  playTrialClip: {
    service: "video-analysis",
    endpoint: "POST /video/trials/clips/:id/play",
    impl: (c) => (id) => wire<TrialClipPlay>(c.enc.video_analysis.playTrialClipLink(id)),
  },
  trialVideoSettings: {
    service: "video-analysis",
    endpoint: "GET /video/trials/settings",
    impl: (c) => () => wire<TrialVideoSettings>(c.enc.video_analysis.trialVideoSettings()),
  },
  saveTrialVideoSettings: {
    service: "video-analysis",
    endpoint: "PUT /video/trials/settings",
    impl: (c) => (i) =>
      wire<TrialVideoSettings>(
        c.enc.video_analysis.saveTrialVideoSettings({
          idempotencyKey: i.idempotencyKey,
          retentionDays: i.retentionDays,
        }),
      ),
  },
};
