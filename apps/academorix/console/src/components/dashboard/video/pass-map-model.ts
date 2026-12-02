// Academorix file contract:
// Purpose: the pure rules of the pass map: where each player stood on average when passing, how big the circle is, the lines between players, and who passed most.
// Boundary: pure functions only; no React, no network. The pass map itself is the server's (`buildPassMap`); a player's position is the mean of the spots the server placed their passes at.
// Runtime: browser
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import type { VideoMatchDataView, VideoPassMap } from "@academorix/api";

export interface PassNode {
  trackId: string;
  /** The confirmed shirt number, or null: drawn grey, "not confirmed yet". */
  number: number | null;
  passes: number;
  /** Metres on the pitch, flipped so our side attacks left to right. */
  xM: number;
  yM: number;
  /** Circle radius in metres (the pitch is drawn in metres). */
  r: number;
}

export interface PassLine {
  fromTrackId: string;
  toTrackId: string;
  count: number;
  /** 0..1 against the busiest pair: the line's weight. */
  weight: number;
}

export interface PassMapScene {
  pitch: { lengthM: number; widthM: number };
  nodes: readonly PassNode[];
  lines: readonly PassLine[];
  /** Players with passes but no spot on the pitch: in the list, not on the map. */
  unplaced: number;
}

export const NODE_MIN_R = 1.3;
export const NODE_MAX_R = 3.2;

/**
 * The scene of one match: players at their mean pass spot, sized by passes made. `attacksPositiveX`
 * says which way our side attacked in the tracking data; the map is flipped when it did not, so the
 * attack always runs left to right (the pitch is a place, never mirrored for a language).
 */
export function passMapScene(
  map: Pick<VideoPassMap, "pitch" | "passes" | "players">,
  edges: VideoMatchDataView["passEdges"] | null,
  attacksPositiveX: boolean,
): PassMapScene {
  const { lengthM: L, widthM: W } = map.pitch;
  const spots = new Map<string, { x: number; y: number; n: number }>();
  for (const p of map.passes) {
    const s = spots.get(p.trackId) ?? { x: 0, y: 0, n: 0 };
    s.x += p.from.xM;
    s.y += p.from.yM;
    s.n += 1;
    spots.set(p.trackId, s);
  }
  const most = Math.max(1, ...map.players.map((p) => p.passes));
  const nodes: PassNode[] = [];
  let unplaced = 0;
  for (const p of map.players) {
    const s = spots.get(p.trackId);
    if (!s || s.n === 0) {
      if (p.passes > 0) unplaced += 1;
      continue;
    }
    const x = s.x / s.n;
    const y = s.y / s.n;
    nodes.push({
      trackId: p.trackId,
      number: p.number,
      passes: p.passes,
      xM: attacksPositiveX ? x : L - x,
      yM: attacksPositiveX ? y : W - y,
      r: NODE_MIN_R + (NODE_MAX_R - NODE_MIN_R) * (p.passes / most),
    });
  }
  const placed = new Set(nodes.map((n) => n.trackId));
  // A pair is drawn once, both directions together, and only between two players that are on the map.
  const pairs = new Map<string, PassLine>();
  for (const e of edges ?? []) {
    if (e.period !== 0 || e.count <= 0) continue;
    if (!placed.has(e.fromTrackId) || !placed.has(e.toTrackId)) continue;
    const [a, b] =
      e.fromTrackId < e.toTrackId ? [e.fromTrackId, e.toTrackId] : [e.toTrackId, e.fromTrackId];
    const key = `${a}|${b}`;
    const line = pairs.get(key);
    if (line) line.count += e.count;
    else pairs.set(key, { fromTrackId: a, toTrackId: b, count: e.count, weight: 0 });
  }
  const top = Math.max(1, ...[...pairs.values()].map((l) => l.count));
  const lines = [...pairs.values()]
    .map((l) => ({ ...l, weight: l.count / top }))
    .sort((a, b) => b.count - a.count || a.fromTrackId.localeCompare(b.fromTrackId));
  return { pitch: map.pitch, nodes, lines, unplaced };
}

export interface PassRankRow {
  trackId: string;
  number: number | null;
  passes: number;
  receivedLinked: number;
  /** passes / the top count, 0..1: the bar's length. */
  share: number;
}

/** Players by passes made, most first, at most `limit` (all of them when null). */
export function passRanking(
  players: VideoPassMap["players"],
  limit: number | null = 7,
): readonly PassRankRow[] {
  const sorted = players
    .filter((p) => p.passes > 0)
    .sort(
      (a, b) => b.passes - a.passes || a.trackId.localeCompare(b.trackId, "en", { numeric: true }),
    );
  const top = sorted[0]?.passes ?? 0;
  return sorted.slice(0, limit ?? sorted.length).map((p) => ({
    trackId: p.trackId,
    number: p.number,
    passes: p.passes,
    receivedLinked: p.received,
    share: top > 0 ? p.passes / top : 0,
  }));
}

/** Whether our side attacked towards +x: the home side does, in the tracking data's frame. */
export const attacksPositiveX = (teamSide: "home" | "away"): boolean => teamSide === "home";
