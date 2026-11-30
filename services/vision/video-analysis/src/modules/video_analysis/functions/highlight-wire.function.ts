/*
 * Player highlight reels on the wire (video.highlights; mirrored by
 * packages/academorix/api/src/core/coaching/highlights.ts). Ids, windows, counts and the featured player's
 * first name only: never another child's name or id, a frame, a face or a URL that outlives five
 * minutes (`HighlightPlayWire` is a fresh signed link per press).
 */

export interface HighlightClipWire {
  id: string;
  ord: number;
  /** goal | save | shot | touch | run */
  kind: string;
  eventTMs: number;
  startMs: number;
  endMs: number;
  /** People blurred in this clip (tracks the coach didn't confirm to a consented athlete). */
  blurredTracks: number;
  untrackedBlurred: number;
  wholeBlurs: number;
}

export interface HighlightReelWire {
  id: string;
  matchId: string;
  fixtureId: string;
  sportKey: string;
  startsAt: string;
  athleteId: string;
  /** The featured player's first name (the coach's roster, or the family's own child). */
  firstName: string;
  /** cutting | pending_approval | approved | rejected | withdrawn | failed */
  status: string;
  clipCount: number;
  durationMs: number;
  blurredTracks: number;
  /** Other consented, confirmed players left visible (a count: never who). */
  othersVisible: number;
  createdAt: string;
  decidedAt: string | null;
  retentionUntil: string | null;
  clips: HighlightClipWire[];
  /**
   * Made by the demo engine, not from the video (`sample-result.ts`): the clip runner was the fake
   * or the match analysis it was cut from was a sample. The apps show "Sample result".
   */
  sample: boolean;
  /**
   * Where it was processed (`processing-place.ts`): the succeeded match analysis its moments came
   * from and the succeeded cut that made its clips, the farthest from Doha of the two; null for the
   * demo engine or before either succeeded. The apps say "Analysed on secure servers in the EU" (or
   * "in the US") from it; never worked out by a client.
   */
  processedIn: "doha" | "eu" | "us" | null;
}

export interface HighlightReviewWire {
  reel: HighlightReelWire;
  /** Single use, bound to the coach, the reel and its version; 15 minutes. Null once decided. */
  approvalToken: string | null;
  approvalExpiresAt: string | null;
}

export interface HighlightPlayWire {
  /** A signed link to the reel in the private bucket, valid for five minutes. */
  url: string;
  expiresAt: string;
}

export interface HighlightCutWire {
  matchId: string;
  /** Reels cut now and waiting for the coach. */
  created: number;
  /** Reels the Doha CPU job is cutting now (they wait for the coach once it finishes). */
  cutting: number;
  /** Consented, confirmed players without a confident moment of a clip kind. */
  withoutMoments: number;
  /** Reels the clip step's result was refused for (nothing of them is kept). */
  failed: number;
  /** The clip step's whole result was refused (nothing of it kept). Absent otherwise. */
  refused?: boolean;
}

export interface FixtureHighlightsWire {
  fixtureId: string;
  reels: HighlightReelWire[];
}

/**
 * The auto stories contract (community service; `stories.auto`): an approved reel a story draft
 * may point at. The community service checks its own photo / marketing consent for every athlete
 * listed and signs the reel through video-analysis; it never stores the file.
 */
export interface HighlightStoryCandidateWire {
  reelId: string;
  fixtureId: string;
  matchId: string;
  featuredAthleteId: string;
  /** Everyone left visible in the reel, the featured athlete included. */
  visibleAthleteIds: string[];
  kinds: string[];
  durationMs: number;
  approvedAt: string;
}
