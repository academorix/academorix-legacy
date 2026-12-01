import type { Id, Iso } from "@academorix/domain";

import type { Idempotent } from "../idempotency";
import type { VideoProcessedIn } from "../vision/video";

/*
 * Player highlight reels (AI scope wave 2; services/vision/video-analysis highlights*.ts). Every
 * endpoint answers not_found while `video.highlights` (or `video.analysis`) is off. A reel shows
 * one confirmed, video-consented player; everyone else in the picture is blurred. A coach approves
 * it with a single-use token before the player's family sees it. Never another child's name, a
 * frame, a face or a lasting URL: `playHighlight` signs the reel for five minutes per press.
 */

export type HighlightReelStatus =
  | "cutting"
  | "pending_approval"
  | "approved"
  | "rejected"
  | "withdrawn"
  | "failed";

export type HighlightClipKind = "goal" | "save" | "shot" | "touch" | "run";

export interface HighlightClipView {
  id: Id<"highlightClip">;
  ord: number;
  kind: HighlightClipKind;
  eventTMs: number;
  startMs: number;
  endMs: number;
  /** People blurred in the clip (tracks nobody confirmed to a consented player). */
  blurredTracks: number;
  untrackedBlurred: number;
  wholeBlurs: number;
}

export interface HighlightReelView {
  id: Id<"highlightReel">;
  matchId: Id<"videoMatch">;
  fixtureId: Id<"fixture">;
  sportKey: string;
  startsAt: Iso;
  athleteId: Id<"athlete">;
  /** The featured player's first name (the coach's roster, or the family's own child). */
  firstName: string;
  status: HighlightReelStatus;
  clipCount: number;
  durationMs: number;
  blurredTracks: number;
  /** Other consented, confirmed players left visible: a count, never who. */
  othersVisible: number;
  createdAt: Iso;
  decidedAt: Iso | null;
  retentionUntil: Iso | null;
  clips: readonly HighlightClipView[];
  /** Server-set: made by the demo engine, not from the video. Show `SampleResultNotice`. */
  sample: boolean;
  /** Server-set: where the reel was processed (its analysis and cut). Show `ProcessedInNotice`. */
  processedIn: VideoProcessedIn;
}

export interface HighlightReview {
  reel: HighlightReelView;
  /** Single use, bound to this coach, the reel and its version; 15 minutes. */
  approvalToken: string | null;
  approvalExpiresAt: Iso | null;
}

export interface HighlightCut {
  matchId: Id<"videoMatch">;
  created: number;
  /** Reels the Doha CPU job is cutting now (they wait for the coach once it finishes). */
  cutting: number;
  withoutMoments: number;
  failed: number;
  /** The clip step's whole result was refused (nothing of it kept). */
  refused?: boolean;
}

export interface HighlightPlay {
  url: string;
  expiresAt: Iso;
}

// --- the season in review reel (L-C1, ACA-1452; `video.seasonReel`) ------------------------------

export interface SeasonReelAward {
  awardId: string;
  name: string;
  level: string | null;
  issuedAt: Iso;
  kind: "medal" | "badge" | (string & {});
}

/** One best moment: goals in a match, a win, or a medal (fixed rules, no model). */
export interface SeasonReelMoment {
  kind: "goals" | "win" | "award" | (string & {});
  on: Iso;
  fixtureId?: string;
  goals?: number;
  ours?: number;
  theirs?: number;
  opponent?: string | null;
  awardId?: string;
  name?: string;
  level?: string | null;
}

/** An approved highlight reel still consented now (plays through `playHighlight`). */
export interface SeasonReelHighlight {
  reelId: Id<"highlightReel">;
  fixtureId: Id<"fixture">;
  startsAt: Iso;
  durationMs: number;
  clipCount: number;
}

/** The shared picture: numbers only, never a name, team, opponent or place. */
export interface SeasonReelPicture {
  academyName: string;
  seasonName: string;
  sessions: number;
  medals: number;
}

export interface SeasonReelContent {
  academyName: string;
  seasonName: string;
  sessions: {
    attended: number;
    total: number;
    byProgram: readonly { label: string; count: number }[];
  };
  awards: { medals: number; badges: number; top: readonly SeasonReelAward[] };
  moments: readonly SeasonReelMoment[];
  highlights: readonly SeasonReelHighlight[];
  picture: SeasonReelPicture;
}

/** A child's season reel as their family sees it (the server's answer for the caller). */
export interface SeasonReelState {
  athleteId: Id<"athlete">;
  firstName: string;
  season: { id: string; name: string; startsOn: string; endsOn: string } | null;
  sessions: { attended: number; needed: number; minimum: number };
  /** An active season and enough sessions to make a reel. */
  eligible: boolean;
  consent: {
    agreed: boolean;
    agreedAt: Iso | null;
    agreedByName: string | null;
    agreedByYou: boolean;
    /** The words' version an agreement names (`agreeSeasonReel`). */
    textVersion: string;
    /** Agreed to older words: ask again. */
    askAgain: boolean;
  };
  /** A guardian (or the adult athlete): may agree, withdraw and make again. */
  canDecide: boolean;
  /** May share the picture. */
  canShare: boolean;
  reel: {
    id: string;
    status: "making" | "ready" | "failed" | (string & {});
    readyAt: Iso | null;
    content: SeasonReelContent | null;
  } | null;
}

export interface HighlightsApi {
  /** Cut reels of an approved match (players without a live reel). The team's coach. */
  cutMatchHighlights(input: Idempotent & { id: Id<"videoMatch"> }): Promise<HighlightCut>;
  /** Reels waiting for the caller's approval. */
  highlightQueue(): Promise<readonly HighlightReelView[]>;
  /** The coach's review, with a fresh single-use approval token while it waits. */
  highlightReview(id: Id<"highlightReel">): Promise<HighlightReview>;
  approveHighlight(
    input: Idempotent & { id: Id<"highlightReel">; approvalToken: string },
  ): Promise<HighlightReelView>;
  rejectHighlight(input: Idempotent & { id: Id<"highlightReel"> }): Promise<HighlightReelView>;
  /** A five-minute signed link (the coach, or the player's own family). */
  playHighlight(id: Id<"highlightReel">): Promise<HighlightPlay>;
  /** Approved reels of a fixture for the caller's persona (own child; adult self; the coach's team). */
  fixtureHighlights(fixtureId: Id<"fixture">): Promise<readonly HighlightReelView[]>;
  /** A child's season in review reel (`video.seasonReel`; the child's guardian or the adult athlete). */
  seasonReel(athleteId: Id<"athlete">): Promise<SeasonReelState>;
  /** A guardian agrees against the words read (`textVersion`); the reel is made. */
  agreeSeasonReel(
    input: Idempotent & { athleteId: Id<"athlete">; textVersion: string },
  ): Promise<SeasonReelState>;
  /** Make the reel again (after a failure); the agreement must stand. */
  remakeSeasonReel(input: Idempotent & { athleteId: Id<"athlete"> }): Promise<SeasonReelState>;
  /** Withdraw: every reel of the child is deleted at once. */
  withdrawSeasonReel(input: Idempotent & { athleteId: Id<"athlete"> }): Promise<SeasonReelState>;
}
