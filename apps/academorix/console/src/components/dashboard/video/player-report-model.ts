// Academorix file contract:
// Purpose: the pure rules of the Players tab (player match report): who can be read, one player's numbers in the order a coach reads them, and which of them reach the family.
// Boundary: pure functions only; no React, no network. Whether a number is shared is the server's `confident` flag (the match's family floor); this file never recomputes it. A name is shown only where the server gave one.
// Runtime: browser
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import type { VideoIdentities, VideoIdentityView, VideoMetricView } from "@academorix/api";

/** What the coach reads first, then what the player did with the ball, in this order. */
export const REPORT_NUMBERS = [
  "distance_m",
  "sprints",
  "top_speed_mps",
  "high_speed_distance_m",
] as const;
export const REPORT_BALL = ["goals", "shots", "passes", "saves"] as const;

export interface RosterEntry {
  trackId: string;
  /** A confirmed player: has a report. */
  readable: boolean;
  athleteName: string | null;
  /** The name the server suggests for an unconfirmed shirt number ("Looks like ..."), or null. */
  suggestedName: string | null;
  shirtNumber: number | null;
  minutes: number | null;
}

export interface Roster {
  /** Confirmed players, by shirt number. */
  readable: readonly RosterEntry[];
  /** Our tracks still to confirm on Who is who. */
  toConfirm: readonly RosterEntry[];
  /** Players with no video analysis consent: a count only, never a name. */
  notConsented: number;
}

const byShirt = (a: RosterEntry, b: RosterEntry): number =>
  (a.shirtNumber ?? Number.MAX_SAFE_INTEGER) - (b.shirtNumber ?? Number.MAX_SAFE_INTEGER) ||
  a.trackId.localeCompare(b.trackId, "en", { numeric: true });

const minutesOf = (x: VideoIdentityView): number | null => {
  const m = x.metrics.find((v) => v.metric === "minutes_on_pitch");
  return m ? m.value : null;
};

/** Our players split into readable and still to confirm; referees and the other side are left out. */
export function reportRoster(data: Pick<VideoIdentities, "identities" | "notConsented">): Roster {
  const ours = data.identities.filter((x) => x.ours && x.role !== "referee");
  const entry = (x: VideoIdentityView): RosterEntry => ({
    trackId: x.trackId,
    readable: x.confirmed && x.athleteId !== null,
    athleteName: x.athleteName,
    suggestedName: x.suggestedName,
    shirtNumber: x.shirtNumber,
    minutes: minutesOf(x),
  });
  const all = ours.map(entry);
  return {
    readable: all.filter((e) => e.readable).sort(byShirt),
    toConfirm: all.filter((e) => !e.readable).sort(byShirt),
    notConsented: data.notConsented,
  };
}

export interface ReportNumber {
  metric: string;
  value: number;
  confidence: number;
  /** The server's word: at or above the match's family floor, so it reaches the family when shared. */
  shared: boolean;
}

/** The listed metrics of one player that the video measured, in the listed order. */
export function reportNumbers(
  metrics: readonly VideoMetricView[],
  keys: readonly string[],
): readonly ReportNumber[] {
  const byKey = new Map(metrics.map((m) => [m.metric, m]));
  return keys.flatMap((k) => {
    const m = byKey.get(k);
    return m
      ? [{ metric: m.metric, value: m.value, confidence: m.confidence, shared: m.confident }]
      : [];
  });
}

/** How many of a player's numbers reach the family and how many are held back. */
export function shareSplit(numbers: readonly ReportNumber[]): { shared: number; held: number } {
  const shared = numbers.filter((n) => n.shared).length;
  return { shared, held: numbers.length - shared };
}
