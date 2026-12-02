// Academorix file contract:
// Purpose: the pure rules of the match video Overview tab: events per five minutes with how sure the video was, who was most involved, and the goals a coach confirmed.
// Boundary: pure functions only; no React, no network. Every figure is the server's (events, metrics, review states); this file only groups and orders them.
// Runtime: browser
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import type { VideoEventView, VideoIdentities, VideoIdentityView } from "@academorix/api";

/** One bar of "When did things happen?": five minutes of video. */
export const OVERVIEW_BUCKET_MS = 300_000;

/** Above this a number reads as "High"; below the match's family floor it reads as "Low, not shared". */
export const HIGH_CONFIDENCE = 0.85;

export type ConfidenceBand = "high" | "medium" | "low" | "none";

/** The word for a confidence: the floor is the match's own (`confidenceThreshold`), never a copy of it. */
export function confidenceBand(confidence: number | null, floor: number): ConfidenceBand {
  if (confidence === null) return "none";
  if (confidence >= Math.max(HIGH_CONFIDENCE, floor)) return "high";
  return confidence >= floor ? "medium" : "low";
}

export interface OverviewBucket {
  index: number;
  startMs: number;
  endMs: number;
  passes: number;
  sprints: number;
  changes: number;
  /** Shots the video saw in the window (a marker over the bar, not a bar). */
  shots: number;
  /** passes + sprints + changes. */
  total: number;
  /** Mean confidence of the events counted; null when nothing was seen. */
  confidence: number | null;
  band: ConfidenceBand;
}

export interface OverviewTimeline {
  buckets: readonly OverviewBucket[];
  maxTotal: number;
  /** The busiest window with events, or null with none. */
  busiest: OverviewBucket | null;
  events: number;
}

/** Events of our side per five minutes. Team-level and opponent events are not counted (the board says "our players"). */
export function overviewTimeline(
  events: readonly VideoEventView[],
  durationS: number | null,
  floor: number,
): OverviewTimeline {
  const own = events.filter((e) => e.side !== "theirs");
  const lastEvent = own.reduce((m, e) => Math.max(m, e.tMs), 0);
  const spanMs = Math.max(lastEvent + 1, (durationS ?? 0) * 1000);
  const count = Math.max(1, Math.ceil(spanMs / OVERVIEW_BUCKET_MS));
  const acc = Array.from({ length: count }, (_, index) => ({
    index,
    startMs: index * OVERVIEW_BUCKET_MS,
    endMs: (index + 1) * OVERVIEW_BUCKET_MS,
    passes: 0,
    sprints: 0,
    changes: 0,
    shots: 0,
    sum: 0,
    seen: 0,
  }));
  for (const e of own) {
    const b = acc[Math.min(count - 1, Math.floor(e.tMs / OVERVIEW_BUCKET_MS))];
    if (!b) continue;
    if (e.kind === "pass") b.passes += 1;
    else if (e.kind === "sprint") b.sprints += 1;
    else if (e.kind === "possession") b.changes += 1;
    else if (e.kind === "shot") b.shots += 1;
    else continue;
    b.sum += e.confidence;
    b.seen += 1;
  }
  const buckets = acc.map((b): OverviewBucket => {
    const confidence = b.seen ? b.sum / b.seen : null;
    return {
      index: b.index,
      startMs: b.startMs,
      endMs: b.endMs,
      passes: b.passes,
      sprints: b.sprints,
      changes: b.changes,
      shots: b.shots,
      total: b.passes + b.sprints + b.changes,
      confidence,
      band: confidenceBand(confidence, floor),
    };
  });
  const busiest = buckets.reduce<OverviewBucket | null>(
    (best, b) => (b.total > 0 && (!best || b.total > best.total) ? b : best),
    null,
  );
  return {
    buckets,
    maxTotal: Math.max(1, ...buckets.map((b) => b.total)),
    busiest,
    events: buckets.reduce((n, b) => n + b.total, 0),
  };
}

export interface InvolvementRow {
  trackId: string;
  athleteName: string | null;
  shirtNumber: number | null;
  value: number;
  confidence: number;
  /** value / the top value, 0..1: the bar's length. */
  share: number;
}

/** Our players by involvements (the player stats the server measured), most first; at most `limit`. */
export function involvementRanking(
  data: Pick<VideoIdentities, "identities" | "playerStats">,
  limit = 5,
): { rows: readonly InvolvementRow[]; total: number } {
  if (!data.playerStats) return { rows: [], total: 0 };
  const all = data.identities
    .filter((x): x is VideoIdentityView => x.ours && x.role !== "referee")
    .flatMap((x) => {
      const m = x.metrics.find((v) => v.metric === "involvements");
      return m
        ? [
            {
              trackId: x.trackId,
              athleteName: x.athleteName,
              shirtNumber: x.shirtNumber,
              value: m.value,
              confidence: m.confidence,
            },
          ]
        : [];
    })
    .sort(
      (a, b) => b.value - a.value || a.trackId.localeCompare(b.trackId, "en", { numeric: true }),
    );
  const top = all[0]?.value ?? 0;
  return {
    total: all.length,
    rows: all.slice(0, limit).map((r) => ({ ...r, share: top > 0 ? r.value / top : 0 })),
  };
}

export interface GoalRow {
  id: string;
  tMs: number;
  side: "ours" | "theirs";
  trackId: string | null;
  /** A name only for a track the server linked to a player who still has a video consent. */
  name: string | null;
  shirtNumber: number | null;
}

/** Goals a coach confirmed (a detected goal is a guess until then), in match order. */
export function confirmedGoals(
  events: readonly VideoEventView[],
  tracks: readonly { trackId: string; shirtNumber: number | null; name: string | null }[],
): readonly GoalRow[] {
  const byTrack = new Map(tracks.map((t) => [t.trackId, t]));
  return events
    .filter((e) => e.kind === "goal" && e.reviewState === "confirmed" && e.side !== "unknown")
    .sort((a, b) => a.tMs - b.tMs)
    .map((e): GoalRow => {
      const tr = e.trackId ? byTrack.get(e.trackId) : undefined;
      const theirs = e.side === "theirs";
      return {
        id: e.id,
        tMs: e.tMs,
        side: theirs ? "theirs" : "ours",
        trackId: theirs ? null : e.trackId,
        name: theirs ? null : (tr?.name ?? null),
        shirtNumber: theirs ? null : (tr?.shirtNumber ?? null),
      };
    });
}
