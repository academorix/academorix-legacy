import type {
  Id,
  Iso,
  VideoEventOutcome,
  VideoMatchDataSupport,
  VideoPassDirection,
  VideoPassMapResult,
  VideoReviewState,
  VideoSetPieceType,
  VideoTagColour,
} from "@academorix/domain";
import type { ActivityJob } from "../insights/assistant";

import type { Idempotent } from "../idempotency";

/*
 * Video analysis (phase 5a, ADR 0041; services/vision/video-analysis). Every endpoint answers
 * not_found while `video.analysis` is off. Numbers come with their confidence; families see only
 * approved numbers of their own child at or above `confidenceThreshold`. Never a frame, a face or
 * a URL to the raw video.
 */

/**
 * The "Sample result" label (vision engine G-15): true when the server marked any of these
 * results as made by the demo engine (`sample` on every analysis read: match, identities, events,
 * moment, family summary, highlight reels, skills attempts and boards, trial day). The marker is
 * the server's; this only folds a list, so a screen that shows several results shows one label.
 * A screen never works it out from a runner name.
 */
export const anySampleResult = (
  results: readonly ({ readonly sample: boolean } | null | undefined)[] | null | undefined,
): boolean => !!results?.some((r) => r?.sample === true);

/**
 * Where a video analysis result was processed (the server's `processedIn`, ADR 0073 and its EU GPU
 * addendum), on every analysis read of every kind (match, identities, events, moment, family
 * summary, highlight reels, skills attempts and boards, trial day): "eu" (the GPU job in the
 * Netherlands), "us" (its fallback, off by default), or null (the CPU job in Doha, where the video
 * is stored; the demo engine; or no succeeded run yet: a run in progress or one that failed says
 * nothing). The server no longer sends "doha"; the value stays in the type for older builds. The apps say "Analysed on secure servers in the EU" (or "in the US") from it, never
 * from a runner.
 */
export type VideoProcessedIn = "doha" | "eu" | "us" | null;

/** The processing place a screen discloses: the EU or the US only (Doha is where the video is). */
export const processedAbroad = (p: VideoProcessedIn | undefined): "eu" | "us" | null =>
  p === "eu" || p === "us" ? p : null;

/**
 * The processing place a screen that shows several results discloses (a skills board and its
 * attempts, a trial session and its trialists): the US when any of them was processed there, else
 * the EU, else nothing. Like `anySampleResult`, it only folds the server's marks.
 */
export const processedAbroadOf = (
  results:
    | readonly ({ readonly processedIn: VideoProcessedIn } | null | undefined)[]
    | null
    | undefined,
): "eu" | "us" | null => {
  const places = (results ?? []).map((r) => processedAbroad(r?.processedIn));
  return places.includes("us") ? "us" : places.includes("eu") ? "eu" : null;
};

export type VideoMatchStatus = "awaiting_upload" | "processing" | "review" | "approved" | "failed";
export type VideoState = "none" | "stored" | "purged";

export interface VideoJobView {
  id: Id<"videoJob">;
  stage: string;
  status: "queued" | "running" | "succeeded" | "failed";
  attempts: number;
  runner: string;
  gpuSeconds: number;
  credits: number;
  errorCode: string | null;
  finishedAt: Iso | null;
}

/** One academy's video analysis runs in the operator's window. */
export interface VideoRunsAcademy {
  tenantId: string;
  name: string;
  runs: number;
  succeeded: number;
  failed: number;
  open: number;
  gpuSeconds: number;
  credits: number;
  videosUsed: number;
  videosHeld: number;
  /** GPU seconds x the GPU's hourly price, micro-US$ (an estimate, not a bill); priced runners only. */
  estimatedCostMicros: number;
  /** Runs of a runner with no price yet (the CPU Cloud Run job), left out of the estimate. */
  unpricedRuns: number;
  /** Footage minutes metered on the runs (the catalogue's per-job rounding; the fake never). */
  footageMinutes: number;
  /** Those minutes at the owner's price, integer minor units; null while no price is set. */
  footageAmountMinor: number | null;
}

/** What kind of work a run was (ADR 0073 decision 13). */
export type VideoRunKind =
  | "match"
  | "highlights"
  | "skills"
  | "trial_analysis"
  | "trial_clips"
  // The Doha face-blur pass a GPU job waits on (ADR 0073 phase B).
  | "blur";

/** The runs of one kind of work across the academies in the window. */
export interface VideoRunsKind {
  kind: VideoRunKind;
  runs: number;
  footageMinutes: number;
  /** GPU seconds, or CPU seconds for the Doha job. */
  computeSeconds: number;
}

/** The rates the view used: both set by an operator in platform settings; neither has a default. */
export interface VideoRunsRates {
  /** The owner's price of a footage minute (integer minor units), or null: no price set. */
  footagePrice: { currency: "AED" | "SAR" | "USD"; minor: number } | null;
  /** The CPU job's cost per job-hour in micro-US$, or null: CPU runs are not priced. */
  cloudRunMicrosPerHour: number | null;
}

/** One run: what ran, how it ended, how long the GPU held it. */
export interface VideoRun {
  jobId: string;
  tenantId: string;
  name: string;
  /**
   * "batch" is the retired AWS Batch runner (ADR 0045); "cloudrun-gpu" the EU GPU job (ADR 0073);
   * "waiting" a request queued with no video worker target (ACA-3996), which ran nowhere.
   */
  runner: "fake" | "rfdetr" | "batch" | "cloudrun" | "cloudrun-gpu" | "waiting";
  kind: VideoRunKind;
  /** Footage minutes the run is metered for (0 for the fake and for work on metered footage). */
  footageMinutes: number;
  status: "queued" | "running" | "succeeded" | "failed";
  /** The stable error code of a failed run; never an error text. */
  errorCode: string | null;
  attempts: number;
  gpuSeconds: number;
  /** An estimate in micro-US$ from the compute seconds; null while the runner has no rate (cloudrun). */
  estimatedCostMicros: number | null;
  createdAt: Iso;
  finishedAt: Iso | null;
}

/** The current month's estimated GPU spend against the worker's budget, and runs per day. */
export interface VideoRunsMonth {
  month: string;
  spendMicros: number;
  budgetMicros: number;
  perDay: readonly { day: string; runs: number }[];
  /** Footage minutes metered this month across the academies. */
  footageMinutes: number;
  /** Those minutes at the owner's price, integer minor units; null while no price is set. */
  footageAmountMinor: number | null;
}

/** Where an academy's footage hours stand this month. */
export type FootageStanding = "ok" | "close" | "used_up";

/** One academy's footage hours this month, in videos (one video = up to `minutesPerVideo`). */
export interface VideoFootageAcademy {
  tenantId: string;
  name: string;
  /** Videos counted this month (reserved or settled). */
  used: number;
  /** The part of `used` held by runs still open. */
  reserved: number;
  /** The plan's videos a month after any contract figure; null = no plan limit. */
  allowance: number | null;
  /** An operator's contract figure raised the plan's videos. */
  contract: boolean;
  /** Purchased videos left (unexpired packs). */
  packsLeft: number;
  /** Videos it can still start this month; null = no plan limit. */
  left: number | null;
  /** used + left; null = no plan limit. */
  total: number | null;
  /** Whole percent of `total` used; null = no plan limit. */
  percent: number | null;
  standing: FootageStanding;
}

/** Footage hours per academy this month (the Ops "close to footage hours" view, V21). */
export interface VideoFootage {
  month: string;
  resetsAt: Iso;
  minutesPerVideo: number;
  closePercent: number;
  /** Academies that used videos this month: used up first, then close, then the rest. */
  academies: readonly VideoFootageAcademy[];
}

/** The Ops app's view of video runs (platform operators only). */
export interface VideoOperatorRuns {
  days: number;
  month: VideoRunsMonth;
  academies: readonly VideoRunsAcademy[];
  kinds: readonly VideoRunsKind[];
  failures: readonly { errorCode: string; count: number }[];
  recent: readonly VideoRun[];
  rates: VideoRunsRates;
  /** Footage hours per academy this month; null when the allowance could not be read. */
  footage: VideoFootage | null;
}

/** One event on the review timeline. */
export interface VideoEventView {
  id: string;
  /**
   * `goal` and `save` count only once a coach confirmed them (goals-saves.ts); `press` and
   * `set_piece` are guesses below the family floor that a coach confirms (match-data.ts).
   */
  kind: "sprint" | "pass" | "shot" | "possession" | "press" | "goal" | "save" | "set_piece";
  tMs: number;
  /** A track of our side, or null (team level): never an athlete. */
  trackId: string | null;
  /** Null for an event a coach added without a spot on the pitch. */
  xM: number | null;
  yM: number | null;
  /** 1 for an event a coach added or corrected. */
  confidence: number;
  source: "detected" | "coach_corrected" | "coach_added";
  editedAt: Iso | null;
  /** Server-set from the kind, source and confidences: a screen never works it out. */
  reviewState: VideoReviewState;
  /*
   * Match data (`video.analysis.matchData`): every field is null while the flag is off and for an
   * event with none. "Needs the pipeline" is the board's word for a null a sport can't produce
   * (`VideoMatchDataView.support`).
   */
  /** Whose event it is: ours, the opponent's (anonymous: no track), or not known. */
  side: "ours" | "theirs" | "unknown" | null;
  /** The half / quarter the event falls in (1-based). */
  period: number | null;
  /** A pass's receiver: a track of our side. */
  receiverTrackId: string | null;
  endXM: number | null;
  endYM: number | null;
  /** A pass's length in metres (start to end). */
  lengthM: number | null;
  direction: VideoPassDirection | null;
  /** A pass: complete | incomplete. A set piece: retained | lost | shot. */
  outcome: VideoEventOutcome | null;
  setPiece: VideoSetPieceType | null;
  /** A press: how many players closed the carrier down. */
  pressers: number | null;
  /** The confidence of the match-data fields above; `confidence` is the event's own. */
  detailConfidence: number | null;
}

/** A match's events and what a coach may tie them to. */
export interface VideoEventsView {
  matchId: Id<"videoMatch">;
  durationS: number | null;
  pitch: { lengthM: number; widthM: number } | null;
  /** `name` only for a track linked to a player who still has a video consent. */
  tracks: readonly { trackId: string; shirtNumber: number | null; name: string | null }[];
  events: readonly VideoEventView[];
  /** Removed in the last 30 days; they can be brought back. */
  removed: readonly (VideoEventView & { removedAt: Iso | null })[];
  /** Edits are accepted only while the match waits for review. */
  editable: boolean;
  /** Server-set: made by the demo engine, not from the video. Show `SampleResultNotice`. */
  sample: boolean;
  /** Server-set: where the result was analysed. Show `ProcessedInNotice`. */
  processedIn: VideoProcessedIn;
}

export interface VideoMatchView {
  id: Id<"videoMatch">;
  fixtureId: Id<"fixture">;
  teamId: Id<"team">;
  sportKey: string;
  teamSide: "home" | "away";
  startsAt: Iso;
  status: VideoMatchStatus;
  videoState: VideoState;
  durationS: number | null;
  uploadedAt: Iso | null;
  retentionUntil: Iso | null;
  /** How many runs this match has had (a retry is a new run). */
  tries: number;
  /** When the latest run started. */
  lastTryAt: Iso | null;
  createdAt: Iso;
  approvedAt: Iso | null;
  job: VideoJobView | null;
  /** AI credits per match minute (one decimal); null before a job ran. */
  creditsPerMatchMinute: number | null;
  counts: { tracks: number; identified: number; toConfirm: number };
  confidenceThreshold: number;
  /**
   * Server-set: the result was made by the demo engine (the fake runner), not from the video.
   * Screens show the "Sample result" notice when true and never work it out from `job.runner`.
   */
  sample: boolean;
  /** Server-set: where the result was analysed. Show `ProcessedInNotice`. */
  processedIn: VideoProcessedIn;
  /**
   * Server-set (ACA-3996): the analysis is queued with no video worker yet. Screens say "Waiting for
   * processing capacity" (never an error, never an ETA); absent on older servers = false.
   */
  waitingForCapacity?: boolean;
}

export interface VideoMetricView {
  metric: string;
  value: number;
  confidence: number;
  confident: boolean;
}

export interface VideoIdentityView {
  trackId: string;
  teamSide: "home" | "away" | "unknown";
  role: "player" | "goalkeeper" | "referee";
  shirtNumber: number | null;
  numberConfidence: number;
  avgXM: number;
  avgYM: number;
  ours: boolean;
  athleteId: Id<"athlete"> | null;
  athleteName: string | null;
  suggestedAthleteId: Id<"athlete"> | null;
  suggestedName: string | null;
  confirmed: boolean;
  metrics: readonly VideoMetricView[];
  /** Where the track spent its time (player stats on): per-mille cells, row-major; else null. */
  heatmap: VideoHeatmapView | null;
}

/** A `cols` x `rows` grid over the pitch (x along the length), each cell 0..1000 per mille. */
export interface VideoHeatmapView {
  cols: number;
  rows: number;
  cells: readonly number[];
}

export interface VideoIdentities {
  matchId: Id<"videoMatch">;
  teamSide: "home" | "away";
  pitch: { lengthM: number; widthM: number } | null;
  identities: readonly VideoIdentityView[];
  roster: readonly {
    athleteId: Id<"athlete">;
    name: string;
    shirtNumber: number | null;
    consented: boolean;
  }[];
  notConsented: number;
  /** `video.analysis.playerStats` is on: minutes, involvements and heat maps are included. */
  playerStats: boolean;
  /** Server-set: made by the demo engine, not from the video. Show `SampleResultNotice`. */
  sample: boolean;
  /** Server-set: where the result was analysed. Show `ProcessedInNotice`. */
  processedIn: VideoProcessedIn;
}

/** One marked landmark: where it sits in the video, as shares of the frame (0..1). */
export interface VideoCalibrationPoint {
  landmark: string;
  u: number;
  v: number;
}

/** A venue's pitch calibration (`video.analysis.calibration`), kept once per venue and sport. */
export interface VideoCalibration {
  matchId: Id<"videoMatch">;
  venue: string;
  sportKey: string;
  pitch: { lengthM: number; widthM: number };
  /** The landmarks a coach can mark for this sport, in metres on that pitch. */
  landmarks: readonly { key: string; xM: number; yM: number }[];
  calibration: {
    points: readonly VideoCalibrationPoint[];
    setAt: Iso;
    setByMe: boolean;
  } | null;
}

export interface VideoUploadStart {
  fileId: Id<"file">;
  uploadId: string;
  partSize: number;
  /** Single-use signed part URLs (PUT the bytes with the declared content type). */
  parts: readonly { partNumber: number; url: string; sizeBytes: number }[];
  /**
   * The Doha bucket's one resumable session instead of parts (then `parts` is empty): the bytes go
   * to `url` in order, `chunkBytes` at a time. A bearer URL: kept in memory only, never stored.
   */
  resumable?: VideoResumableSession;
  expiresAt: Iso;
}

/** A GCS resumable upload session for one object (see `VideoUploadStart.resumable`). */
export interface VideoResumableSession {
  url: string;
  chunkBytes: number;
}

export interface VideoSummary {
  fixtureId: Id<"fixture">;
  matches: readonly {
    matchId: Id<"videoMatch">;
    sportKey: string;
    approvedAt: Iso;
    /** Who shared the numbers (the approving staff member's display name); null when unknown. */
    sharedBy: string | null;
    athletes: readonly {
      athleteId: Id<"athlete">;
      firstName: string;
      metrics: readonly VideoMetricView[];
    }[];
    /** Server-set: made by the demo engine, not from the video. Show `SampleResultNotice`. */
    sample: boolean;
    /** Server-set: where the result was analysed. Show `ProcessedInNotice`. */
    processedIn: VideoProcessedIn;
  }[];
}

/** One token at a match moment: our player, an opponent or the ball (pitch metres). */
export interface VideoMomentPlacement {
  kind: "player" | "opponent" | "ball";
  trackId: string;
  xM: number;
  yM: number;
  number: number | null;
  /** Only a coach-confirmed, consented athlete of our roster. */
  athleteId: Id<"athlete"> | null;
  /** That athlete's short name; empty for everyone else. */
  label: string;
}

/** Who is where at a moment (`video.studioMoment`; not_found while it is off). */
export interface VideoMoment {
  matchId: Id<"videoMatch">;
  tMs: number;
  durationS: number;
  sportKey: string;
  pitch: { lengthM: number; widthM: number };
  /** The Coach Studio surface the board uses; null when the sport has no field board. */
  surfaceId: string | null;
  placements: readonly VideoMomentPlacement[];
  /** Players not seen near that moment (or beyond the board's 60 tokens). */
  leftOut: number;
  /** Shots, as quick picks for a moment. */
  keyMoments: readonly { tMs: number; kind: string }[];
  /** Server-set: made by the demo engine, not from the video. Show `SampleResultNotice`. */
  sample: boolean;
  /** Server-set: where the result was analysed. Show `ProcessedInNotice`. */
  processedIn: VideoProcessedIn;
}

export interface VideoMomentBoard {
  boardId: Id<"board">;
  title: string;
  placed: number;
  leftOut: number;
}

// --- match data (video.analysis.matchData, ACA-2829) -------------------------------------------

/** A half / quarter in video time. A detected break waits for a coach to confirm it by marking the periods. */
export interface VideoPeriodView {
  index: number;
  startMs: number;
  endMs: number;
  source: "coach" | "detected";
  confidence: number;
  reviewState: "confirmed" | "needs_review";
}

/** One per-player number for a period (1..n) or the whole match (0). */
export interface VideoPeriodMetricView {
  trackId: string;
  period: number;
  metric: string;
  value: number;
  confidence: number;
  confident: boolean;
}

/** One side's counts in a period (0: the whole match); the opponent's are counts with no track. */
export interface VideoTeamFiguresView {
  side: "ours" | "theirs";
  period: number;
  passesComplete: number;
  passesIncomplete: number;
  shots: number;
  presses: number;
  setPieces: readonly { type: VideoSetPieceType; count: number }[];
  /** Events of this side still waiting for a coach's check. */
  needsReview: number;
}

/** Completed passes between two of our tracks in a period (0: the whole match): the pass network. */
export interface VideoPassEdgeView {
  fromTrackId: string;
  toTrackId: string;
  period: number;
  count: number;
}

export interface VideoMatchDataView {
  matchId: Id<"videoMatch">;
  sportKey: string;
  teamSide: "home" | "away";
  durationS: number | null;
  /** What the pipeline produces for this sport; anything else is "needs the pipeline", never an empty chart. */
  support: VideoMatchDataSupport;
  periods: readonly VideoPeriodView[];
  /** The periods can be marked (the match waits for review). */
  periodsEditable: boolean;
  /** Periods are known, their per-period numbers are not (marked after the run): a new analysis recomputes them. */
  periodMetricsPending: boolean;
  /** Our side's tracks; `name` only for a track linked to a player who still has a video consent. */
  tracks: readonly { trackId: string; shirtNumber: number | null; name: string | null }[];
  playerMetrics: readonly VideoPeriodMetricView[];
  teams: readonly VideoTeamFiguresView[];
  passEdges: readonly VideoPassEdgeView[];
  /** Server-set: made by the demo engine, not from the video. Show `SampleResultNotice`. */
  sample: boolean;
  /** Server-set: where the result was analysed. Show `ProcessedInNotice`. */
  processedIn: VideoProcessedIn;
}

/** A coach's tag: a sport's suggestion (its words come from the app's catalog) or the coach's own name. */
export interface VideoTagView {
  id: string;
  presetKey: string | null;
  name: string | null;
  colour: VideoTagColour;
}

/** A tag on a moment: a clip window from `tMs`, optionally on an event and on one of our tracks. */
export interface VideoTagMarkView {
  id: string;
  tagId: string;
  tMs: number;
  durationMs: number;
  eventId: string | null;
  trackId: string | null;
  note: string | null;
  createdAt: Iso;
}

export interface VideoPlaylistView {
  id: string;
  title: string;
  note: string | null;
  /** The tagged moments in order. */
  items: readonly { markId: string; note: string | null }[];
  createdAt: Iso;
  updatedAt: Iso;
}

export interface VideoLibraryView {
  matchId: Id<"videoMatch">;
  sportKey: string;
  /** Tags and playlists can be changed (the analysis is ready for review or shared). */
  editable: boolean;
  /** The match video is still kept (30 days): its moments can be played. */
  videoKept: boolean;
  presets: readonly { key: string; colour: VideoTagColour }[];
  tags: readonly VideoTagView[];
  marks: readonly VideoTagMarkView[];
  playlists: readonly VideoPlaylistView[];
  tracks: readonly { trackId: string; shirtNumber: number | null; name: string | null }[];
}

/** Where a match's tracking file stands (ADR 0080). */
export interface VideoTrackingStoreView {
  state: "stored" | "rewrite_pending" | "deleted";
  rows: number | null;
  recomputedAt: string | null;
  recomputeWanted: boolean;
  expiresAt: string;
  deletedReason: string | null;
}

/** A match's windows, edges and network numbers from the data platform (`video.analysis.dataPlatform`). */
export interface VideoMatchAnalyticsView {
  matchId: Id<"videoMatch">;
  status: string;
  teamSide: string;
  durationS: number | null;
  seasonKey: string;
  /** worker: recomputed from the tracking file; sample: the shared demo results; null: none yet. */
  source: "worker" | "sample" | null;
  trackingStore: VideoTrackingStoreView | null;
  /** Our side's tracks; an athlete only while consented; never a name (the roster names them). */
  tracks: readonly {
    trackId: string;
    shirtNumber: number | null;
    athleteId: Id<"athlete"> | null;
  }[];
  windows: readonly {
    trackId: string;
    startMs: number;
    metric: string;
    value: number;
    confidence: number;
    confident: boolean;
  }[];
  passEdges: readonly { fromTrackId: string; toTrackId: string; period: number; count: number }[];
  togetherEdges: readonly { aTrackId: string; bTrackId: string; period: number; seconds: number }[];
  network: readonly { trackId: string | null; period: number; metric: string; value: number }[];
}

export interface VideoRecomputeView {
  outcome: "worker" | "sample" | "needs_pipeline" | "rewrite_pending";
  analytics: VideoMatchAnalyticsView;
}

export interface VideoSeasonFigureView {
  athleteId: Id<"athlete"> | null;
  metric: string;
  matches: number;
  total: number;
  best: number;
  average: number;
  sample: boolean;
}

export interface VideoMatchFigureView {
  matchId: Id<"videoMatch">;
  fixtureId: Id<"fixture">;
  startsAt: string;
  sample: boolean;
  period: number;
  metric: string;
  value: number;
  players: number;
  confidence: number | null;
}

export interface VideoTeamAnalyticsView {
  teamId: Id<"team">;
  seasonKey: string;
  team: readonly VideoSeasonFigureView[];
  players: readonly VideoSeasonFigureView[];
  matches: readonly VideoMatchFigureView[];
}

export interface VideoAthleteAnalyticsView {
  athleteId: Id<"athlete">;
  teamId: Id<"team">;
  seasonKey: string;
  season: readonly VideoSeasonFigureView[];
  matches: readonly VideoMatchFigureView[];
  windows: readonly {
    matchId: Id<"videoMatch">;
    startMs: number;
    metric: string;
    value: number;
    confidence: number;
  }[];
}

/** One cited moment: the match and the window to play, and what matched. */
export interface VideoSearchResultView {
  matchId: Id<"videoMatch">;
  fixtureId: Id<"fixture">;
  startsAt: string;
  sourceKind: "event" | "tag_mark" | "playlist" | "playlist_item";
  sourceId: string;
  tMs: number;
  durationMs: number;
  trackId: string | null;
  athleteId: Id<"athlete"> | null;
  text: string;
  score: number;
}

export interface VideoSearchView {
  query: string;
  results: readonly VideoSearchResultView[];
}

/**
 * A match's pass map, pass patterns and quadrant chart (`video.passMap`; not_found while it is
 * off), for the team's coach. Built from the match's pass events (`buildPassMap` in the domain
 * package): a pass is linked to the next pass of another of our players inside a few seconds, so
 * its end spot and receiver are inferred, never measured. A track carries a number and a short
 * label only when a coach confirmed it and its athlete still has a video consent; every other
 * player of ours is a track id alone, and an opponent's pass is only counted (`totals.unattributed`).
 * No athlete id, ever. Band, lane and quadrant words are tokens: the app says them in its own terms.
 */
export interface VideoPassMap extends VideoPassMapResult {
  matchId: Id<"videoMatch">;
  sportKey: string;
  /** Server-set: made by the demo engine, not from the video. Show `SampleResultNotice`. */
  sample: boolean;
}

/** What is known of a match's spoken note (the audio comes through `playVideoMatchNote`). */
export interface VideoMatchNoteInfo {
  id: Id<"videoMatchNote">;
  /** Whole seconds, as the recorder measured them. */
  durationS: number;
  recordedAt: Iso;
  /** The caller recorded it (another coach of the team may replace or remove it too). */
  mine: boolean;
}

/**
 * The coach's spoken note on a match (`video.matchNote`; not_found while it is off): one short
 * voice recording kept with the match, for the team's coaches and the staff who may open the
 * match, never for a family. It is never transcribed or analysed.
 */
export interface VideoMatchNote {
  matchId: Id<"videoMatch">;
  /** Null: no note on this match yet. */
  note: VideoMatchNoteInfo | null;
}

/** A five-minute signed link to the recording; one per press, never cached, every opening audited. */
export interface VideoMatchNotePlay {
  url: string;
  expiresAt: Iso;
  durationS: number;
}

export interface VideoAnalysisApi {
  /**
   * The video work the caller started (match analyses, highlight reel builds, skills attempts),
   * newest first, at most 50 (the Activity panel's "Jobs" tab). not_found while video is off.
   */
  myVideoJobs(): Promise<{ jobs: readonly ActivityJob[] }>;
  /** The coach of the fixture's team starts the analysis (one per fixture and team). */
  createVideoMatch(input: Idempotent & { fixtureId: Id<"fixture"> }): Promise<VideoMatchView>;
  videoMatches(fixtureId: Id<"fixture">): Promise<readonly VideoMatchView[]>;
  videoMatch(id: Id<"videoMatch">): Promise<VideoMatchView>;
  requestMatchUpload(
    input: Idempotent & { id: Id<"videoMatch">; name: string; mime: string; sizeBytes: number },
  ): Promise<VideoUploadStart>;
  /** Every part is up: the analysis starts (the local fake runner before the video DPIA). */
  matchUploaded(input: Idempotent & { id: Id<"videoMatch"> }): Promise<VideoMatchView>;
  matchIdentities(id: Id<"videoMatch">): Promise<VideoIdentities>;
  /** Platform operators: runs per academy, failures by code, GPU seconds (Ops app). */
  videoOperatorRuns(q?: { days?: number }): Promise<VideoOperatorRuns>;
  /** The review timeline: events and the tracks they may name. */
  videoEvents(id: Id<"videoMatch">): Promise<VideoEventsView>;
  /** Add an event the run missed (review only). */
  addVideoEvent(
    input: Idempotent & {
      id: Id<"videoMatch">;
      kind: VideoEventView["kind"];
      tMs: number;
      trackId?: string | null;
      /** Both or neither; without a spot the event counts but has none on the heat map. */
      xM?: number | null;
      yM?: number | null;
      /** Match data (`video.analysis.matchData`): a set piece's type (required for a set piece), an outcome, a pass's receiver. */
      setPiece?: VideoSetPieceType | null;
      outcome?: VideoEventOutcome | null;
      receiverTrackId?: string | null;
    },
  ): Promise<VideoEventView>;
  /** Correct an event's kind, time, track or position (review only). */
  updateVideoEvent(
    input: Idempotent & {
      id: Id<"videoMatch">;
      eventId: string;
      kind?: VideoEventView["kind"];
      tMs?: number;
      trackId?: string | null;
      /** A number sets the spot, null clears it. Both together. */
      xM?: number | null;
      yM?: number | null;
      setPiece?: VideoSetPieceType | null;
      outcome?: VideoEventOutcome | null;
      receiverTrackId?: string | null;
    },
  ): Promise<VideoEventView>;
  /** Bring back an event removed in the last 30 days (Undo). */
  restoreVideoEvent(
    input: Idempotent & { id: Id<"videoMatch">; eventId: string },
  ): Promise<VideoEventView>;
  /** Remove an event that was not real (review only); it stays 30 days so it can come back. */
  removeVideoEvent(
    input: Idempotent & { id: Id<"videoMatch">; eventId: string },
  ): Promise<{ ok: boolean }>;
  setTrackIdentity(
    input: Idempotent & {
      id: Id<"videoMatch">;
      trackId: string;
      athleteId: Id<"athlete"> | null;
    },
  ): Promise<VideoIdentityView>;
  /** "Review and share": confident numbers of consented, confirmed players reach development. */
  approveMatch(input: Idempotent & { id: Id<"videoMatch"> }): Promise<VideoMatchView>;
  /** Cancel the run that is going; the match is failed again (tried again or deleted). */
  cancelMatchAnalysis(input: Idempotent & { id: Id<"videoMatch"> }): Promise<VideoMatchView>;
  /** A failed analysis tried again (the raw video is kept 30 days; at most three tries per match). */
  retryMatchAnalysis(input: Idempotent & { id: Id<"videoMatch"> }): Promise<VideoMatchView>;
  deleteVideoMatch(input: Idempotent & { id: Id<"videoMatch"> }): Promise<{ ok: boolean }>;
  /** Approved numbers for the caller's persona (own child; adult athlete self; the coach's team). */
  videoSummary(fixtureId: Id<"fixture">): Promise<VideoSummary>;
  /** The match venue's calibration and landmarks (not_found while `video.analysis.calibration` is off). */
  matchCalibration(id: Id<"videoMatch">): Promise<VideoCalibration>;
  /** Save the venue's calibration: four or more landmarks marked on the video (no frame is sent). */
  setMatchCalibration(
    input: Idempotent & {
      id: Id<"videoMatch">;
      points: readonly VideoCalibrationPoint[];
      pitch?: { lengthM: number; widthM: number } | null;
    },
  ): Promise<VideoCalibration>;
  /** Periods, per-player numbers per period, us against them and the pass network (not_found while `video.analysis.matchData` is off). */
  videoMatchData(id: Id<"videoMatch">): Promise<VideoMatchDataView>;
  /** A coach marks the periods (halves, quarters) of the match video; review only. Per-period numbers wait for a new analysis. */
  setMatchPeriods(
    input: Idempotent & {
      id: Id<"videoMatch">;
      periods: readonly { startMs: number; endMs: number }[];
    },
  ): Promise<VideoMatchDataView>;
  /** The match's coach tags, tagged moments and playlists, and the sport's suggested tags. */
  videoLibrary(id: Id<"videoMatch">): Promise<VideoLibraryView>;
  /** A match's windows, edges, network numbers and its tracking file's state (`video.analysis.dataPlatform`). */
  videoMatchAnalytics(id: Id<"videoMatch">): Promise<VideoMatchAnalyticsView>;
  /** Work a match's numbers out again from its tracking file (no GPU, no new analysis). */
  recomputeVideoMatch(input: Idempotent & { id: Id<"videoMatch"> }): Promise<VideoRecomputeView>;
  /** A team's season from the aggregates: the team's and its consented players' figures, each match. */
  videoTeamAnalytics(input: {
    teamId: Id<"team">;
    season?: string;
  }): Promise<VideoTeamAnalyticsView>;
  /** A consented player's season in one team; with `matchId`, that match's periods and windows. */
  videoAthleteAnalytics(input: {
    athleteId: Id<"athlete">;
    teamId: Id<"team">;
    season?: string;
    matchId?: Id<"videoMatch">;
  }): Promise<VideoAthleteAnalyticsView>;
  /** Find moments by text across a team's analysed matches; every result cites the match and window. */
  searchVideoMoments(input: {
    teamId: Id<"team">;
    q: string;
    matchId?: Id<"videoMatch">;
    athleteId?: Id<"athlete">;
    limit?: number;
  }): Promise<VideoSearchView>;
  /** A tag for the sport: one of its suggestions (`presetKey`) or the coach's own `name`. */
  createVideoTag(
    input: Idempotent & {
      id: Id<"videoMatch">;
      presetKey?: string | null;
      name?: string | null;
      colour?: VideoTagColour | null;
    },
  ): Promise<VideoTagView>;
  /** Tag a moment: a clip window of 1 to 60 seconds (10 by default), optionally on an event and one of our tracks. */
  addVideoTagMark(
    input: Idempotent & {
      id: Id<"videoMatch">;
      tagId: string;
      tMs: number;
      durationMs?: number | null;
      eventId?: string | null;
      trackId?: string | null;
      note?: string | null;
    },
  ): Promise<VideoTagMarkView>;
  /** Take a tag off a moment (it leaves every playlist it was in). */
  removeVideoTagMark(
    input: Idempotent & { id: Id<"videoMatch">; markId: string },
  ): Promise<{ ok: boolean }>;
  /** A playlist of tagged moments: the given `markIds` in order, or every moment with `tagId`. */
  createVideoPlaylist(
    input: Idempotent & {
      id: Id<"videoMatch">;
      title: string;
      note?: string | null;
      markIds?: readonly string[] | null;
      tagId?: string | null;
    },
  ): Promise<VideoPlaylistView>;
  /** Change a playlist's title or note and/or replace its moments (in the order given). */
  updateVideoPlaylist(
    input: Idempotent & {
      id: Id<"videoMatch">;
      playlistId: string;
      title?: string;
      note?: string | null;
      items?: readonly { markId: string; note?: string | null }[];
    },
  ): Promise<VideoPlaylistView>;
  deleteVideoPlaylist(
    input: Idempotent & { id: Id<"videoMatch">; playlistId: string },
  ): Promise<{ ok: boolean }>;
  /** Who is where at `tMs` of the match (the team's coach; `video.studioMoment`). */
  matchMoment(input: { id: Id<"videoMatch">; tMs: number }): Promise<VideoMoment>;
  /** A new Coach Studio board for the team with everyone at that moment (`title`: the app's words). */
  openMomentInStudio(
    input: Idempotent & { id: Id<"videoMatch">; tMs: number; title: string },
  ): Promise<VideoMomentBoard>;
  /**
   * The pass map, patterns and quadrant chart of an analysed match (the team's coach;
   * `video.passMap`). `fromMs` / `toMs` narrow it to a spell of the match.
   */
  videoPassMap(input: {
    id: Id<"videoMatch">;
    fromMs?: number;
    toMs?: number;
  }): Promise<VideoPassMap>;
  /** The match's spoken note, or none (staff only; `video.matchNote`). */
  videoMatchNote(id: Id<"videoMatch">): Promise<VideoMatchNote>;
  /**
   * Keep a recording with the match, replacing an earlier note. `fileId` is the caller's own clean
   * upload made with the files purpose `match_note` (the voice recorder of messages, with the
   * recording's length): the same audio types, at most 5 MB and 5 minutes.
   */
  setVideoMatchNote(
    input: Idempotent & { id: Id<"videoMatch">; fileId: Id<"file"> },
  ): Promise<VideoMatchNote>;
  /** Take the note away; its file is deleted. */
  removeVideoMatchNote(input: Idempotent & { id: Id<"videoMatch"> }): Promise<{ ok: boolean }>;
  /** A five-minute link to the recording (each opening is audited). */
  playVideoMatchNote(id: Id<"videoMatch">): Promise<VideoMatchNotePlay>;
}

/** Still being analysed: poll the match until the job settles. */
export const videoMatchProcessing = (match: Pick<VideoMatchView, "status"> | undefined): boolean =>
  match?.status === "processing";
