// Academorix file contract:
// Purpose: one stored event as the review timeline and the analytics read it, with its review state and, while match data is on, its side, period and pass detail.
// Boundary: pure: no Encore, no database. Never an athlete id; an opponent's event has no track and no receiver (stored that way at ingest); a pass's length is derived here, never stored.
// Runtime: encore service (video-analysis), also plain node for tests
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import { videoPassLengthM, videoReviewState, VIDEO_SET_PIECE_TYPES } from "@academorix/domain";

import { sideWord } from "./match-data-rules";
import type { VideoEventWire } from "./wire.function";

/** The fields of a stored event the wire reads (`VideoEventRow`). */
export interface StoredEvent {
  id: string;
  kind: string;
  tMs: number;
  trackId?: string | null;
  xM?: number | null;
  yM?: number | null;
  confidence: number;
  source: string;
  editedAt?: Date | null;
  side?: string | null;
  period?: number | null;
  receiverTrackId?: string | null;
  endXM?: number | null;
  endYM?: number | null;
  direction?: string | null;
  outcome?: string | null;
  setPiece?: string | null;
  pressers?: number | null;
  detailConfidence?: number | null;
}

const directionOf = (d: string | null | undefined): VideoEventWire["direction"] =>
  d === "forward" || d === "backward" || d === "lateral" ? d : null;

const setPieceOf = (s: string | null | undefined): VideoEventWire["setPiece"] =>
  VIDEO_SET_PIECE_TYPES.find((t) => t === s) ?? null;

const sideOf = (s: string | null): VideoEventWire["side"] =>
  s === "ours" || s === "theirs" || s === "unknown" ? s : null;

/**
 * The event on the wire. `matchOn` is the academy's `video.analysis.matchData` flag: off, the match
 * data stored while it was on is hidden again (null), and the review state counts the event's own
 * confidence only. `ourSide` is the match's team side (home | away), so the worker's side word
 * becomes ours / theirs / unknown.
 */
export function eventWire(e: StoredEvent, ourSide: string, matchOn: boolean): VideoEventWire {
  const end =
    matchOn && e.endXM != null && e.endYM != null && e.xM != null && e.yM != null
      ? {
          endXM: e.endXM,
          endYM: e.endYM,
          lengthM: videoPassLengthM({ xM: e.xM, yM: e.yM }, { endXM: e.endXM, endYM: e.endYM }),
        }
      : { endXM: null, endYM: null, lengthM: null };
  return {
    id: e.id,
    kind: e.kind,
    tMs: e.tMs,
    trackId: e.trackId ?? null,
    xM: e.xM ?? null,
    yM: e.yM ?? null,
    confidence: e.confidence,
    source: e.source,
    editedAt: e.editedAt?.toISOString() ?? null,
    reviewState: videoReviewState({
      kind: e.kind,
      source: e.source,
      confidence: e.confidence,
      detailConfidence: matchOn ? (e.detailConfidence ?? null) : null,
    }),
    side: matchOn ? sideOf(sideWord(e.side, ourSide)) : null,
    period: matchOn ? (e.period ?? null) : null,
    receiverTrackId: matchOn ? (e.receiverTrackId ?? null) : null,
    ...end,
    direction: matchOn ? directionOf(e.direction) : null,
    outcome: matchOn ? (e.outcome ?? null) : null,
    setPiece: matchOn ? setPieceOf(e.setPiece) : null,
    pressers: matchOn ? (e.pressers ?? null) : null,
    detailConfidence: matchOn ? (e.detailConfidence ?? null) : null,
  };
}
