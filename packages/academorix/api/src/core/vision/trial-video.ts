import type { Iso, RegistrationId } from "@academorix/domain";

import type { TrialCandidateId, TrialSlotId } from "../academy/trials";
import type { VideoProcessedIn, VideoUploadStart } from "./video";

import type { Idempotent } from "../idempotency";

/*
 * Trial-day assessment from video (AI scope wave 2; services/vision/video-analysis trial-day*.ts).
 * Every endpoint answers not_found while `video.trialDay` (or `video.analysis`) is off, and for
 * anyone without `registrations.review` at the trial's team. A trialist without a valid video
 * consent on the trial registration appears with `consent: "missing"` and nothing else: they are
 * blurred and get no clips or stats. Never a frame, a face or a lasting URL: `playTrialClip` signs
 * one clip for five minutes per press.
 */

export type TrialVideoSessionId = `vts_${string}`;
export type TrialClipId = `vtc_${string}`;

export type TrialVideoSessionStatus = "awaiting_upload" | "analysing" | "review" | "failed";
export type TrialVideoState = "none" | "stored" | "purged";
export type TrialVideoOutcome = "open" | "joined" | "closed";

export interface TrialVideoStat {
  /** The video metric catalogue key (distance_m, top_speed_mps, sprints …). */
  metric: string;
  value: number;
  confidence: number;
}

export interface TrialClipView {
  id: TrialClipId;
  ord: number;
  kind: "goal" | "save" | "shot" | "touch" | "run";
  eventTMs: number;
  startMs: number;
  endMs: number;
  /** People blurred in the clip: everyone but the trialist. */
  blurredTracks: number;
  untrackedBlurred: number;
  wholeBlurs: number;
}

export interface TrialistVideo {
  candidateId: TrialCandidateId;
  firstName: string;
  lastName: string;
  outcome: TrialVideoOutcome;
  /**
   * Where the trialist's video consent stands (ACA-2158): valid, the footage may be used;
   * ask_again, a yes to an older consent text (blurred, nothing deleted); refused, a no or a
   * withdrawal (blurred, clips and stats deleted); missing, never asked (blurred). Only valid
   * gets a track, clips or stats.
   */
  consent: "valid" | "ask_again" | "refused" | "missing";
  trackId: string | null;
  bibNumber: number | null;
  assessment: {
    id: string;
    status: "cutting" | "ready" | "failed";
    clipCount: number;
    blurredTracks: number;
    /** When these clips and stats are deleted (the trial's retention). */
    purgeAt: Iso;
    /** Server-set: cut by the demo engine or from a sample session. */
    sample: boolean;
    /** Server-set: where the clips were processed (the analysis and the cut). */
    processedIn: VideoProcessedIn;
  } | null;
  stats: readonly TrialVideoStat[];
  clips: readonly TrialClipView[];
  /** Server-set: made by the demo engine, not from the video. Show `SampleResultNotice`. */
  sample: boolean;
  /** Server-set: where the result was analysed. Show `ProcessedInNotice`. */
  processedIn: VideoProcessedIn;
}

export interface TrialVideoTrack {
  trackId: string;
  role: "player" | "goalkeeper" | "referee";
  bibNumber: number | null;
  numberConfidence: number;
  candidateId: TrialCandidateId | null;
}

export interface TrialVideoSession {
  id: TrialVideoSessionId;
  slotId: TrialSlotId;
  status: TrialVideoSessionStatus;
  videoState: TrialVideoState;
  durationS: number | null;
  uploadedAt: Iso | null;
  /** The raw video is purged on this date (30 days after upload). */
  retentionUntil: Iso | null;
  runner: string | null;
  gpuSeconds: number;
  credits: number;
  errorCode: string | null;
  createdAt: Iso;
  /** Server-set: made by the demo engine, not from the video. Show `SampleResultNotice`. */
  sample: boolean;
  /** Server-set: where the result was analysed. Show `ProcessedInNotice`. */
  processedIn: VideoProcessedIn;
}

export interface TrialVideoSlot {
  slotId: TrialSlotId;
  teamName: string;
  sportKey: string;
  startsAt: Iso;
  session: TrialVideoSession | null;
  tracks: readonly TrialVideoTrack[];
  trialists: readonly TrialistVideo[];
  withoutConsent: number;
  retentionDays: number;
}

export interface TrialistLookup {
  slotId: TrialSlotId;
  sessionId: TrialVideoSessionId | null;
  trialist: TrialistVideo;
}

export interface TrialAssessCut {
  sessionId: TrialVideoSessionId;
  created: number;
  /** Assessments the Doha CPU job is cutting now (ready once it finishes). */
  cutting: number;
  withoutMoments: number;
  failed: number;
}

export interface TrialClipPlay {
  url: string;
  expiresAt: Iso;
}

export interface TrialVideoSettings {
  retentionDays: number;
  defaultDays: number;
  minDays: number;
  maxDays: number;
  /** The server's answer: may the caller change the retention. */
  canEdit: boolean;
}

export interface TrialVideoApi {
  /** A trial session's video page (registrations.review at the team). */
  trialVideoSlot(slotId: TrialSlotId): Promise<TrialVideoSlot>;
  /** Start the trial session's video (one per trial session). */
  createTrialVideo(input: Idempotent & { slotId: TrialSlotId }): Promise<TrialVideoSession>;
  requestTrialVideoUpload(
    input: Idempotent & {
      id: TrialVideoSessionId;
      name: string;
      mime: string;
      sizeBytes: number;
    },
  ): Promise<VideoUploadStart>;
  /** Every part is up: stored 30 days and analysed. */
  trialVideoUploaded(input: Idempotent & { id: TrialVideoSessionId }): Promise<TrialVideoSession>;
  /** Link a track to a consented trialist (or clear it with null). */
  setTrialTrack(
    input: Idempotent & {
      id: TrialVideoSessionId;
      trackId: string;
      candidateId: TrialCandidateId | null;
    },
  ): Promise<TrialVideoSlot>;
  /** Cut every linked, consented trialist's clips (each keeps only themself visible). */
  assessTrialVideo(input: Idempotent & { id: TrialVideoSessionId }): Promise<TrialAssessCut>;
  deleteTrialVideo(input: Idempotent & { id: TrialVideoSessionId }): Promise<{ ok: boolean }>;
  /** One trialist's clips and stats, by trial candidate or registration id. */
  trialistVideo(
    input: { candidateId: TrialCandidateId } | { registrationId: RegistrationId },
  ): Promise<TrialistLookup>;
  /** A five-minute signed link to one clip. */
  playTrialClip(id: TrialClipId): Promise<TrialClipPlay>;
  trialVideoSettings(): Promise<TrialVideoSettings>;
  saveTrialVideoSettings(
    input: Idempotent & { retentionDays: number },
  ): Promise<TrialVideoSettings>;
}

/** Still being analysed: poll the trial session's video page until it settles. */
export const trialVideoSettling = (slot: Pick<TrialVideoSlot, "session"> | undefined): boolean =>
  slot?.session?.status === "analysing";
