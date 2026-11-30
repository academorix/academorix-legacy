/*
 * Trial-day assessment on the wire (video.trialDay; mirrored by
 * packages/academorix/api/src/core/vision/trial-video.ts). For registrations.review staff only. Trialists'
 * names come from people per request (never stored here); a trialist without a valid video
 * consent appears with `consent: "missing"` and nothing else: no track, no stats, no clips.
 * Never a frame, a face or a URL that outlives five minutes.
 */

export interface TrialVideoStatWire {
  /** distance_m | top_speed_mps | sprints | … (the video metric catalogue) */
  metric: string;
  value: number;
  confidence: number;
}

export interface TrialClipWire {
  id: string;
  ord: number;
  /** goal | save | shot | touch | run */
  kind: string;
  eventTMs: number;
  startMs: number;
  endMs: number;
  /** People blurred in this clip: everyone but the trialist. */
  blurredTracks: number;
  untrackedBlurred: number;
  wholeBlurs: number;
}

export interface TrialAssessmentWire {
  id: string;
  /** cutting | ready | failed */
  status: string;
  clipCount: number;
  blurredTracks: number;
  /** When these clips and stats are deleted (the trial's retention). */
  purgeAt: string;
  /** Cut by the demo engine or from a sample session ("Sample result"; `sample-result.ts`). */
  sample: boolean;
  /**
   * Where the clips were processed (`processing-place.ts`): the session's succeeded analysis and
   * the succeeded cut, the farthest from Doha of the two; null for the demo engine or before either
   * succeeded. The apps say "Analysed on secure servers in the EU" (or "in the US") from it.
   */
  processedIn: "doha" | "eu" | "us" | null;
}

export interface TrialistVideoWire {
  candidateId: string;
  firstName: string;
  lastName: string;
  /** open | joined | closed */
  outcome: string;
  /**
   * Where the trialist's video consent stands (ACA-2158): valid, the footage may be used;
   * ask_again, a yes to an older consent text (blurred, nothing deleted); refused, a no or a
   * withdrawal (blurred, clips and stats deleted); missing, never asked (blurred). Only valid
   * gets a track, clips or stats.
   */
  consent: "valid" | "ask_again" | "refused" | "missing";
  trackId: string | null;
  bibNumber: number | null;
  assessment: TrialAssessmentWire | null;
  stats: TrialVideoStatWire[];
  clips: TrialClipWire[];
  /**
   * This trialist's stats or clips were made by the demo engine, not from the video
   * (`sample-result.ts`): the apps show "Sample result". Server-set; a client never works it out.
   */
  sample: boolean;
  /**
   * Where this trialist's stats and clips were processed (see `TrialAssessmentWire.processedIn`);
   * null without a valid consent, a track, or a succeeded analysis on a real job.
   */
  processedIn: "doha" | "eu" | "us" | null;
}

export interface TrialVideoTrackWire {
  trackId: string;
  /** player | goalkeeper | referee */
  role: string;
  bibNumber: number | null;
  numberConfidence: number;
  /** The trialist linked to this track (consented only), else null. */
  candidateId: string | null;
}

export interface TrialVideoSessionWire {
  id: string;
  slotId: string;
  /** awaiting_upload | analysing | review | failed */
  status: string;
  /** none | stored | purged */
  videoState: string;
  durationS: number | null;
  uploadedAt: string | null;
  /** The raw video is purged on this date (30 days after upload). */
  retentionUntil: string | null;
  runner: string | null;
  gpuSeconds: number;
  credits: number;
  errorCode: string | null;
  createdAt: string;
  /** The session's tracks and stats were made by the demo engine ("Sample result"). */
  sample: boolean;
  /**
   * Where the session's tracks and stats were processed (`processing-place.ts`): its succeeded
   * analysis job; null for the demo engine or before the analysis succeeded.
   */
  processedIn: "doha" | "eu" | "us" | null;
}

export interface TrialVideoSlotWire {
  slotId: string;
  teamName: string;
  sportKey: string;
  startsAt: string;
  session: TrialVideoSessionWire | null;
  tracks: TrialVideoTrackWire[];
  trialists: TrialistVideoWire[];
  /** Trialists without a valid consent (blurred, no clips or stats). */
  withoutConsent: number;
  retentionDays: number;
}

export interface TrialistLookupWire {
  slotId: string;
  sessionId: string | null;
  trialist: TrialistVideoWire;
}

export interface TrialAssessCutWire {
  sessionId: string;
  /** Assessments cut now. */
  created: number;
  /** Assessments the Doha CPU job is cutting now (ready once it finishes). */
  cutting: number;
  /** Linked, consented trialists without a confident moment of a clip kind. */
  withoutMoments: number;
  /** Assessments the clip step's result was refused for (nothing of them kept). */
  failed: number;
}

export interface TrialClipPlayWire {
  /** A signed link to the clip in the private bucket, valid for five minutes. */
  url: string;
  expiresAt: string;
}

export interface TrialVideoSettingsWire {
  retentionDays: number;
  defaultDays: number;
  minDays: number;
  maxDays: number;
  canEdit: boolean;
}
