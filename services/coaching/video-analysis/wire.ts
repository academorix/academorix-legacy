import type { VideoPassMapResult } from "@academorix/domain";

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
  /** How many runs this match has had (a retry is a new run). */
  tries: number;
  /** When the latest run started. */
  lastTryAt: string | null;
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
  /**
   * Made by the demo engine, not from the video (`sample-result.ts`): the apps show "Sample result".
   * Server-set from the runner that produced it; a client never works it out.
   */
  sample: boolean;
  /**
   * Where the result was analysed when outside Doha (`processing-place.ts`): "eu" (the GPU job in
   * europe-west4) or "us" (its fallback); null for the CPU job in Doha, the demo engine or before a
   * run ("doha" is never sent). The apps say
   * "Analysed on secure servers in the EU" (or "in the US") from it; never worked out by a client.
   */
  processedIn: "doha" | "eu" | "us" | null;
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
  /** Where the track spent its time (player stats on): per-mille cells, row-major; else null. */
  heatmap: VideoHeatmapWire | null;
}

export interface VideoHeatmapWire {
  cols: number;
  rows: number;
  cells: number[];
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
  /** `video.analysis.playerStats` is on: minutes, involvements and heat maps are part of the answer. */
  playerStats: boolean;
  /** Made by the demo engine, not from the video ("Sample result"; see `VideoMatchWire.sample`). */
  sample: boolean;
  /** Where the result was analysed (see `VideoMatchWire.processedIn`). */
  processedIn: "doha" | "eu" | "us" | null;
}

export interface VideoCalibrationPointWire {
  landmark: string;
  /** Shares of the video frame (0..1): across, down. */
  u: number;
  v: number;
}

export interface VideoCalibrationWire {
  matchId: string;
  /** The fixture's venue as it names it; a calibration is kept once per venue (and sport). */
  venue: string;
  sportKey: string;
  pitch: { lengthM: number; widthM: number };
  /** The landmarks a coach can mark for this sport, in metres on that pitch. */
  landmarks: { key: string; xM: number; yM: number }[];
  /** The saved calibration for this venue, or null. */
  calibration: {
    points: VideoCalibrationPointWire[];
    setAt: string;
    setByMe: boolean;
  } | null;
}

export interface VideoUploadStartWire {
  fileId: string;
  uploadId: string;
  partSize: number;
  parts: { partNumber: number; url: string; sizeBytes: number }[];
  /**
   * The Doha bucket's one resumable session (then `parts` is empty): send the bytes to `url` in
   * order, `chunkBytes` at a time. A bearer URL: keep it in memory only.
   */
  resumable?: { url: string; chunkBytes: number };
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
    /**
     * The display name of the staff member who approved and shared the numbers (identity's
     * directory, name only); null when that account is gone or the directory did not answer.
     */
    sharedBy: string | null;
    athletes: VideoSummaryAthleteWire[];
    /** Made by the demo engine, not from the video ("Sample result"; see `VideoMatchWire.sample`). */
    sample: boolean;
    /** Where the result was analysed (see `VideoMatchWire.processedIn`). */
    processedIn: "doha" | "eu" | "us" | null;
  }[];
}

// --- Coach Studio moments (video.studioMoment) ------------------------------------------------

export interface VideoMomentPlacementWire {
  /** player (our side) | opponent | ball */
  kind: string;
  trackId: string;
  /** Pitch metres (x along the length, y across from the far touchline). */
  xM: number;
  yM: number;
  number: number | null;
  /** Only a coach-confirmed athlete of our roster with a current video analysis consent. */
  athleteId: string | null;
  /** That athlete's short name ("Adam H."); empty for everyone else. */
  label: string;
}

export interface VideoMomentWire {
  matchId: string;
  tMs: number;
  durationS: number;
  sportKey: string;
  pitch: { lengthM: number; widthM: number };
  /** The Coach Studio surface the board uses; null when the sport has no field board. */
  surfaceId: string | null;
  placements: VideoMomentPlacementWire[];
  /** Players of either side not seen near this moment (or beyond the board's 60 tokens). */
  leftOut: number;
  /** Shots in the match, as quick picks for a moment. */
  keyMoments: { tMs: number; kind: string }[];
  /** Made by the demo engine, not from the video ("Sample result"; see `VideoMatchWire.sample`). */
  sample: boolean;
  /** Where the result was analysed (see `VideoMatchWire.processedIn`). */
  processedIn: "doha" | "eu" | "us" | null;
}

export interface VideoMomentBoardWire {
  boardId: string;
  title: string;
  placed: number;
  leftOut: number;
}

// --- "Ask about this match" (ai.video.ask): the assistant's read -------------------------------

export interface VideoMatchEventsWire {
  fixtureId: string;
  /** Null when our team's match is not analysed yet (or still processing). */
  match: {
    matchId: string;
    sportKey: string;
    status: string;
    durationS: number;
    /** Every track of the match: our side, theirs or unknown; the athlete only when named. */
    tracks: {
      trackId: string;
      /** ours | theirs | unknown */
      side: string;
      role: string;
      shirtNumber: number | null;
      /** A coach-confirmed athlete of our roster with a current video analysis consent, else null. */
      athleteId: string | null;
      firstName: string | null;
    }[];
    events: {
      kind: string;
      tMs: number;
      trackId: string | null;
      /** Null for an event a coach added without a spot on the pitch. */
      xM: number | null;
      yM: number | null;
      confidence: number;
    }[];
    metrics: { trackId: string; metric: string; value: number; confidence: number }[];
    /** Events beyond the cap (the read returns the first `events.length`). */
    eventsLeftOut: number;
    /** Made by the demo engine, not from the video ("Sample result"; see `VideoMatchWire.sample`). */
    sample: boolean;
    /** Where the result was analysed (see `VideoMatchWire.processedIn`). */
    processedIn: "doha" | "eu" | "us" | null;
  } | null;
}

/** One event on the review timeline (a coach may correct, remove or add events in review). */
export interface VideoEventWire {
  id: string;
  /** sprint | pass | shot | possession | press */
  kind: string;
  tMs: number;
  /** A track of our side, or null (team level). Never an athlete id. */
  trackId: string | null;
  /** Null for an event a coach added without a spot on the pitch. */
  xM: number | null;
  yM: number | null;
  /** 1 for an event a coach added or corrected. */
  confidence: number;
  /** detected | coach_corrected | coach_added */
  source: string;
  editedAt: string | null;
}

export interface VideoEventsWire {
  matchId: string;
  durationS: number | null;
  pitch: { lengthM: number; widthM: number } | null;
  /** Our side's tracks an event may be tied to; `name` only for a track linked to a consented player. */
  tracks: { trackId: string; shirtNumber: number | null; name: string | null }[];
  events: VideoEventWire[];
  /** Events removed in the last 30 days (they can be brought back). */
  removed: (VideoEventWire & { removedAt: string | null })[];
  /** Whether the match is in review (the only state that accepts edits). */
  editable: boolean;
  /** Made by the demo engine, not from the video ("Sample result"; see `VideoMatchWire.sample`). */
  sample: boolean;
  /** Where the result was analysed (see `VideoMatchWire.processedIn`). */
  processedIn: "doha" | "eu" | "us" | null;
}

// --- Pass map and spoken note (video.passMap, video.matchNote; ACA-1430) -------------------------

/**
 * A match's pass map, patterns and quadrant chart for the team's coach (`buildPassMap` in the
 * domain package). A track carries a number and a label only when a coach confirmed it and its
 * athlete still has a video consent (re-read on every call); every other track of ours is just its
 * track id. Never an athlete id, an opponent or a frame.
 */
export interface VideoPassMapWire extends VideoPassMapResult {
  matchId: string;
  sportKey: string;
  /** Made by the demo engine, not from the video ("Sample result"; see `VideoMatchWire.sample`). */
  sample: boolean;
}

/** What is known of a match's spoken note (never the audio or a link: `VideoMatchNotePlayWire`). */
export interface VideoMatchNoteInfoWire {
  id: string;
  durationS: number;
  recordedAt: string;
  /** The caller recorded it (a team's other coach may replace or remove it too). */
  mine: boolean;
}

export interface VideoMatchNoteWire {
  matchId: string;
  /** Null: no note on this match yet. */
  note: VideoMatchNoteInfoWire | null;
}

/** A five-minute signed link to the recording; not cached, one per press, every one audited. */
export interface VideoMatchNotePlayWire {
  url: string;
  expiresAt: string;
  durationS: number;
}
