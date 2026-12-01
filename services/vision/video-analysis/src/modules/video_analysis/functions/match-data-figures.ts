// Academorix file contract:
// Purpose: the two teams' counts and the pass network of a match, from its stored events.
// Boundary: pure: no Encore, no database. An event of the other side is a count with no track; the network holds only completed passes between two tracks of our side.
// Runtime: encore service (video-analysis), also plain node for tests
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import { videoReviewState, VIDEO_SET_PIECE_TYPES } from "@academorix/domain";

import { sideWord } from "./match-data-rules";
import type { VideoPassEdgeWire, VideoTeamFiguresWire } from "./wire.function";

/** The fields of a stored event the counts read. */
export interface CountedEvent {
  kind: string;
  side?: string | null;
  period?: number | null;
  outcome?: string | null;
  setPiece?: string | null;
  source: string;
  confidence: number;
  detailConfidence?: number | null;
}

/** The fields of a stored event the network reads. */
export interface NetworkEvent {
  kind: string;
  outcome?: string | null;
  trackId?: string | null;
  receiverTrackId?: string | null;
  period?: number | null;
}

/** Counts of one side's events in one period (0: the whole match). */
export function teamFigures(
  events: readonly CountedEvent[],
  ourSide: string,
  periods: readonly number[],
): VideoTeamFiguresWire[] {
  const out: VideoTeamFiguresWire[] = [];
  for (const period of [0, ...periods])
    for (const side of ["ours", "theirs"] as const) {
      const mine = events.filter(
        (e) => sideWord(e.side, ourSide) === side && (period === 0 || e.period === period),
      );
      out.push({
        side,
        period,
        passesComplete: mine.filter((e) => e.kind === "pass" && e.outcome === "complete").length,
        passesIncomplete: mine.filter((e) => e.kind === "pass" && e.outcome === "incomplete")
          .length,
        shots: mine.filter((e) => e.kind === "shot").length,
        presses: mine.filter((e) => e.kind === "press").length,
        setPieces: VIDEO_SET_PIECE_TYPES.map((type) => ({
          type,
          count: mine.filter((e) => e.kind === "set_piece" && e.setPiece === type).length,
        })).filter((x) => x.count > 0),
        needsReview: mine.filter(
          (e) =>
            videoReviewState({
              kind: e.kind,
              source: e.source,
              confidence: e.confidence,
              detailConfidence: e.detailConfidence ?? null,
            }) === "needs_review",
        ).length,
      });
    }
  return out;
}

/** Completed passes between two of our tracks, per period (0: the whole match). */
export function passNetwork(
  events: readonly NetworkEvent[],
  periods: readonly number[],
): VideoPassEdgeWire[] {
  const out: VideoPassEdgeWire[] = [];
  for (const period of [0, ...periods]) {
    const counts = new Map<string, VideoPassEdgeWire>();
    for (const e of events) {
      if (e.kind !== "pass" || e.outcome !== "complete" || !e.trackId || !e.receiverTrackId)
        continue;
      if (period !== 0 && e.period !== period) continue;
      const key = `${e.trackId}>${e.receiverTrackId}`;
      const edge = counts.get(key);
      if (edge) edge.count++;
      else
        counts.set(key, {
          fromTrackId: e.trackId,
          toTrackId: e.receiverTrackId,
          period,
          count: 1,
        });
    }
    out.push(
      ...[...counts.values()].sort(
        (x, y) => y.count - x.count || x.fromTrackId.localeCompare(y.fromTrackId),
      ),
    );
  }
  return out;
}
