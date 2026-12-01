import type { Id, Iso } from "@academorix/domain";

import type { Idempotent } from "../idempotency";
import type { VideoProcessedIn } from "../vision/video";

/*
 * Player highlight reels (AI scope wave 2; services/academorix/coaching/video-analysis highlights*.ts). Every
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
}
