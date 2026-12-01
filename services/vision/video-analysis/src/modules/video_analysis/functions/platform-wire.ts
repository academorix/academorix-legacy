// Academorix file contract:
// Purpose: the wire shapes of the Vision data platform's endpoints (ADR 0080): a match's analytics (windows, edges, network numbers, the tracking file's state), a recompute's outcome, a team's and a player's season, and a search's cited moments.
// Boundary: types only; numbers, track ids, public ids and short texts; a name never (the apps name a track or athlete from the roster they already hold, consent re-checked there).
// Runtime: encore service (video-analysis)
// Governing contract: apps/academorix/docs/src/internal/adr/0080-vision-data-platform.md

/** Where a match's tracking file stands. */
export interface VideoTrackingStoreWire {
  state: "stored" | "rewrite_pending" | "deleted";
  rows: number | null;
  recomputedAt: string | null;
  recomputeWanted: boolean;
  expiresAt: string;
  deletedReason: string | null;
}

export interface VideoWindowFigureWire {
  trackId: string;
  startMs: number;
  metric: string;
  value: number;
  confidence: number;
  confident: boolean;
}

export interface VideoPassEdgeWire {
  fromTrackId: string;
  toTrackId: string;
  period: number;
  count: number;
}

export interface VideoTogetherEdgeWire {
  aTrackId: string;
  bTrackId: string;
  period: number;
  seconds: number;
}

export interface VideoNetworkFigureWire {
  /** Null: the team's own number (density, reciprocity …). */
  trackId: string | null;
  period: number;
  metric: string;
  value: number;
}

/** One match's analytics from the data platform (`GET /video/matches/:id/analytics`). */
export interface VideoMatchAnalyticsWire {
  matchId: string;
  status: string;
  teamSide: string;
  durationS: number | null;
  seasonKey: string;
  /** Where the windows, edges and network numbers came from: the worker's recompute, the shared sample, or none yet. */
  source: "worker" | "sample" | null;
  trackingStore: VideoTrackingStoreWire | null;
  /** Our side's tracks; a shirt number only where kept; never a name. */
  tracks: { trackId: string; shirtNumber: number | null; athleteId: string | null }[];
  windows: VideoWindowFigureWire[];
  passEdges: VideoPassEdgeWire[];
  togetherEdges: VideoTogetherEdgeWire[];
  network: VideoNetworkFigureWire[];
}

/** What a recompute request did, and the match's analytics now. */
export interface VideoRecomputeWire {
  /** worker: queued on the Doha CPU job; sample: the shared results loaded; needs_pipeline: no tracking file; rewrite_pending: the file is being rewritten first. */
  outcome: "worker" | "sample" | "needs_pipeline" | "rewrite_pending";
  analytics: VideoMatchAnalyticsWire;
}

/** One season figure of a player (athleteId set) or the team (null). */
export interface VideoSeasonFigureWire {
  athleteId: string | null;
  metric: string;
  matches: number;
  total: number;
  best: number;
  average: number;
  /** Counted from matches the demo engine analysed (labelled, kept apart). */
  sample: boolean;
}

/** One approved match's figure for the team or a player, per period (0 = the whole match). */
export interface VideoMatchFigureWire {
  matchId: string;
  fixtureId: string;
  startsAt: string;
  sample: boolean;
  period: number;
  metric: string;
  value: number;
  /** The team: how many measured players it sums; a player: 1. */
  players: number;
  confidence: number | null;
}

/** A team's season (`GET /video/teams/:teamId/analytics`). */
export interface VideoTeamAnalyticsWire {
  teamId: string;
  seasonKey: string;
  team: VideoSeasonFigureWire[];
  /** Consented players of the team's roster only. */
  players: VideoSeasonFigureWire[];
  matches: VideoMatchFigureWire[];
}

/** A player's season in one team (`GET /video/athletes/:athleteId/analytics`). */
export interface VideoAthleteAnalyticsWire {
  athleteId: string;
  teamId: string;
  seasonKey: string;
  season: VideoSeasonFigureWire[];
  matches: VideoMatchFigureWire[];
  windows: {
    matchId: string;
    startMs: number;
    metric: string;
    value: number;
    confidence: number;
  }[];
}

/** One cited moment a search found: the match and the window to play, and what matched. */
export interface VideoSearchResultWire {
  matchId: string;
  fixtureId: string;
  startsAt: string;
  sourceKind: "event" | "tag_mark" | "playlist" | "playlist_item";
  sourceId: string;
  tMs: number;
  durationMs: number;
  trackId: string | null;
  /** Only for a player who is still consented. */
  athleteId: string | null;
  text: string;
  score: number;
}

export interface VideoSearchWire {
  query: string;
  results: VideoSearchResultWire[];
}
