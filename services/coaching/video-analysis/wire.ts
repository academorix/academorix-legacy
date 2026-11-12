/*
 * video-analysis on the wire (mirrored by packages/academorix/api/src/video.ts). Numbers with
 * their confidence, ids and the coach's roster names only: never a frame, a face, a URL to the
 * raw video or another family's child.
 */

export interface VideoJobWire {
  id: string;
  stage: string;
  status: string;
  attempts: number;
  runner: string;
  gpuSeconds: number;
  credits: number;
  errorCode: string | null;
  finishedAt: string | null;
}

export interface VideoMatchWire {
  id: string;
  fixtureId: string;
  teamId: string;
  sportKey: string;
  /** Our side in the fixture: home | away. */
  teamSide: string;
  startsAt: string;
  /** awaiting_upload | processing | review | approved | failed */
  status: string;
  /** none | stored | purged */
  videoState: string;
  durationS: number | null;
  uploadedAt: string | null;
  retentionUntil: string | null;
  createdAt: string;
  approvedAt: string | null;
  job: VideoJobWire | null;
  /** AI credits of the analysis per match minute (one decimal); null before a job ran. */
  creditsPerMatchMinute: number | null;
  counts: {
    /** Our side's player tracks. */
    tracks: number;
    /** Tracks a coach linked to a consented athlete. */
    identified: number;
    /** Tracks with a suggested athlete still to confirm. */
    toConfirm: number;
  };
  /** The family confidence threshold (numbers below it never reach families). */
  confidenceThreshold: number;
}

export interface VideoMetricWire {
  metric: string;
  value: number;
  confidence: number;
  /** At or above the family threshold. */
  confident: boolean;
}

export interface VideoIdentityWire {
  trackId: string;
  teamSide: string;
  role: string;
  shirtNumber: number | null;
  numberConfidence: number;
  avgXM: number;
  avgYM: number;
  /** Our side (assignable); the other side's tracks are never linked to anyone. */
  ours: boolean;
  athleteId: string | null;
  athleteName: string | null;
  /** The consented roster athlete wearing that shirt number, for the coach to confirm. */
  suggestedAthleteId: string | null;
  suggestedName: string | null;
  confirmed: boolean;
  metrics: VideoMetricWire[];
}

export interface VideoRosterEntryWire {
  athleteId: string;
  name: string;
  shirtNumber: number | null;
  /** A current video analysis consent: only these can be identified. */
  consented: boolean;
}

export interface VideoIdentitiesWire {
  matchId: string;
  teamSide: string;
  pitch: { lengthM: number; widthM: number } | null;
  identities: VideoIdentityWire[];
  roster: VideoRosterEntryWire[];
  /** Roster athletes without consent: they stay unidentified and get no numbers. */
  notConsented: number;
}

export interface VideoUploadStartWire {
  fileId: string;
  uploadId: string;
  partSize: number;
  parts: { partNumber: number; url: string; sizeBytes: number }[];
  expiresAt: string;
}

export interface VideoSummaryAthleteWire {
  athleteId: string;
  firstName: string;
  metrics: VideoMetricWire[];
}

export interface VideoSummaryWire {
  fixtureId: string;
  matches: {
    matchId: string;
    sportKey: string;
    approvedAt: string;
    athletes: VideoSummaryAthleteWire[];
  }[];
}
