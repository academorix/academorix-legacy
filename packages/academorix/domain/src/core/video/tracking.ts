/**
 * The Vision data platform's shared shapes (ADR 0080): the tracking job's result, the aggregate
 * metric lists and the season a match counts in.
 *
 * `VideoTrackingResultV1` mirrors `workers/vision/video-analysis/src/worker/tracking/schema.py` field for field
 * and is strict the same way: a result with any field outside it (an athlete id, a name, an embedding)
 * is refused. Track ids and numbers only.
 */

export const VIDEO_TRACKING_SCHEMA_VERSION = 1;
/** The window the per-5-minute numbers use (ms). */
export const VIDEO_WINDOW_MS = 300_000;
const MAX_PERIODS = 8;
const MAX_ROWS = 20_000;
const MAX_FILE_TRACKS = 400;
const TRACK_ID = /^t[0-9]{1,6}$/;
const STORE_ID = /^(t[0-9]{1,6}|ball)$/;
const SHA256 = /^[0-9a-f]{64}$/;

/** Per-player numbers per period (the analysis's own keys, `video_period_metrics`). */
export const VIDEO_TRACKING_METRICS = [
  "distance_m",
  "high_speed_distance_m",
  "top_speed_mps",
  "sprints",
  "passes",
  "shots",
  "minutes_on_pitch",
  "involvements",
  "passes_received",
  "presses",
] as const;
export type VideoTrackingMetric = (typeof VIDEO_TRACKING_METRICS)[number];

/** Per-player numbers per 5-minute window. */
export const VIDEO_WINDOW_METRICS = [
  "distance_m",
  "high_speed_distance_m",
  "top_speed_mps",
  "sprints",
] as const;
export type VideoWindowMetric = (typeof VIDEO_WINDOW_METRICS)[number];

/** Pass-network numbers per track (computed in the worker). */
export const VIDEO_NETWORK_METRICS = [
  "passes_made",
  "passes_received",
  "partners",
  "betweenness",
] as const;
export type VideoNetworkMetric = (typeof VIDEO_NETWORK_METRICS)[number];

/** Pass-network numbers per team (computed in the worker). */
export const VIDEO_TEAM_NETWORK_METRICS = ["tracks", "passes", "density", "reciprocity"] as const;
export type VideoTeamNetworkMetric = (typeof VIDEO_TEAM_NETWORK_METRICS)[number];

export interface VideoTrackingFile {
  rows: number;
  trackIds: string[];
  bytes: number;
  sha256: string;
}
export interface VideoTrackingMetricRow {
  trackId: string;
  period: number;
  metric: VideoTrackingMetric;
  value: number;
  confidence: number;
}
export interface VideoTrackingWindowRow {
  trackId: string;
  startMs: number;
  metric: VideoWindowMetric;
  value: number;
  confidence: number;
}
export interface VideoTrackingPassEdge {
  fromTrackId: string;
  toTrackId: string;
  period: number;
  count: number;
}
export interface VideoTrackingTogetherEdge {
  aTrackId: string;
  bTrackId: string;
  period: number;
  seconds: number;
}
export interface VideoTrackingNetworkRow {
  trackId: string;
  period: number;
  metric: VideoNetworkMetric;
  value: number;
}
export interface VideoTrackingTeamRow {
  period: number;
  metric: VideoTeamNetworkMetric;
  value: number;
}

export interface VideoTrackingResultV1 {
  schemaVersion: 1;
  kind: "tracking";
  op: "recompute" | "rewrite";
  runner?: "fake" | "cloudrun";
  gpuSeconds?: number;
  file: VideoTrackingFile;
  metrics: VideoTrackingMetricRow[];
  windows: VideoTrackingWindowRow[];
  passEdges: VideoTrackingPassEdge[];
  togetherEdges: VideoTrackingTogetherEdge[];
  network: VideoTrackingNetworkRow[];
  team: VideoTrackingTeamRow[];
  droppedTracks: string[];
}

// --- the strict reader ------------------------------------------------------------------------

class Refused extends Error {}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function record(v: unknown, at: string, allowed: readonly string[]): Record<string, unknown> {
  if (!isRecord(v)) throw new Refused(`${at}: expected an object`);
  const extra = Object.keys(v).filter((k) => !allowed.includes(k));
  if (extra.length) throw new Refused(`${at}: unexpected field ${extra[0]}`);
  return v;
}

function int(v: unknown, at: string, min: number, max: number): number {
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max)
    throw new Refused(`${at}: expected a whole number from ${min} to ${max}`);
  return v;
}

function num(v: unknown, at: string, min: number, max: number): number {
  if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max)
    throw new Refused(`${at}: expected a number from ${min} to ${max}`);
  return v;
}

function text(v: unknown, at: string, pattern: RegExp): string {
  if (typeof v !== "string" || !pattern.test(v)) throw new Refused(`${at}: not allowed`);
  return v;
}

function oneOf<T extends string>(v: unknown, at: string, values: readonly T[]): T {
  const found = values.find((x) => x === v);
  if (found === undefined) throw new Refused(`${at}: not one of the allowed values`);
  return found;
}

function list(v: unknown, at: string, max: number): unknown[] {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > max)
    throw new Refused(`${at}: expected at most ${max} items`);
  return v;
}

function fileOf(v: unknown): VideoTrackingFile {
  const f = record(v, "file", ["rows", "trackIds", "bytes", "sha256"]);
  const ids = list(f.trackIds, "file.trackIds", MAX_FILE_TRACKS).map((x, i) =>
    text(x, `file.trackIds.${i}`, STORE_ID),
  );
  // Sorted (code units, as Python sorts) and unique.
  const sorted = [...new Set(ids)].sort();
  if (sorted.length !== ids.length || sorted.some((x, i) => x !== ids[i]))
    throw new Refused("file.trackIds: sorted and unique");
  return {
    rows: int(f.rows, "file.rows", 0, Number.MAX_SAFE_INTEGER),
    trackIds: ids,
    bytes: int(f.bytes, "file.bytes", 0, Number.MAX_SAFE_INTEGER),
    sha256: text(f.sha256, "file.sha256", SHA256),
  };
}

function parse(raw: unknown): VideoTrackingResultV1 {
  const r = record(raw, "result", [
    "schemaVersion",
    "kind",
    "op",
    "runner",
    "gpuSeconds",
    "file",
    "metrics",
    "windows",
    "passEdges",
    "togetherEdges",
    "network",
    "team",
    "droppedTracks",
  ]);
  if (r.schemaVersion !== 1) throw new Refused("schemaVersion: expected 1");
  if (r.kind !== "tracking") throw new Refused("kind: expected tracking");
  const op = oneOf(r.op, "op", ["recompute", "rewrite"] as const);
  const runner =
    r.runner === undefined ? undefined : oneOf(r.runner, "runner", ["fake", "cloudrun"] as const);
  const gpuSeconds =
    r.gpuSeconds === undefined ? undefined : int(r.gpuSeconds, "gpuSeconds", 0, 86_400);
  const metrics = list(r.metrics, "metrics", MAX_ROWS).map((x, i) => {
    const m = record(x, `metrics.${i}`, ["trackId", "period", "metric", "value", "confidence"]);
    return {
      trackId: text(m.trackId, `metrics.${i}.trackId`, TRACK_ID),
      period: int(m.period, `metrics.${i}.period`, 0, MAX_PERIODS),
      metric: oneOf(m.metric, `metrics.${i}.metric`, VIDEO_TRACKING_METRICS),
      value: num(m.value, `metrics.${i}.value`, 0, 100_000),
      confidence: num(m.confidence, `metrics.${i}.confidence`, 0, 1),
    };
  });
  const windows = list(r.windows, "windows", MAX_ROWS).map((x, i) => {
    const w = record(x, `windows.${i}`, ["trackId", "startMs", "metric", "value", "confidence"]);
    return {
      trackId: text(w.trackId, `windows.${i}.trackId`, TRACK_ID),
      startMs: int(w.startMs, `windows.${i}.startMs`, 0, 4 * 3600 * 1000),
      metric: oneOf(w.metric, `windows.${i}.metric`, VIDEO_WINDOW_METRICS),
      value: num(w.value, `windows.${i}.value`, 0, 100_000),
      confidence: num(w.confidence, `windows.${i}.confidence`, 0, 1),
    };
  });
  const passEdges = list(r.passEdges, "passEdges", MAX_ROWS).map((x, i) => {
    const e = record(x, `passEdges.${i}`, ["fromTrackId", "toTrackId", "period", "count"]);
    return {
      fromTrackId: text(e.fromTrackId, `passEdges.${i}.fromTrackId`, TRACK_ID),
      toTrackId: text(e.toTrackId, `passEdges.${i}.toTrackId`, TRACK_ID),
      period: int(e.period, `passEdges.${i}.period`, 0, MAX_PERIODS),
      count: int(e.count, `passEdges.${i}.count`, 1, 10_000),
    };
  });
  const togetherEdges = list(r.togetherEdges, "togetherEdges", MAX_ROWS).map((x, i) => {
    const e = record(x, `togetherEdges.${i}`, ["aTrackId", "bTrackId", "period", "seconds"]);
    const a = text(e.aTrackId, `togetherEdges.${i}.aTrackId`, TRACK_ID);
    const b = text(e.bTrackId, `togetherEdges.${i}.bTrackId`, TRACK_ID);
    if (!(a < b)) throw new Refused(`togetherEdges.${i}: the smaller id first`);
    return {
      aTrackId: a,
      bTrackId: b,
      period: int(e.period, `togetherEdges.${i}.period`, 0, MAX_PERIODS),
      seconds: int(e.seconds, `togetherEdges.${i}.seconds`, 1, 4 * 3600),
    };
  });
  const network = list(r.network, "network", MAX_ROWS).map((x, i) => {
    const n = record(x, `network.${i}`, ["trackId", "period", "metric", "value"]);
    return {
      trackId: text(n.trackId, `network.${i}.trackId`, TRACK_ID),
      period: int(n.period, `network.${i}.period`, 0, MAX_PERIODS),
      metric: oneOf(n.metric, `network.${i}.metric`, VIDEO_NETWORK_METRICS),
      value: num(n.value, `network.${i}.value`, 0, 100_000),
    };
  });
  const team = list(r.team, "team", 200).map((x, i) => {
    const t = record(x, `team.${i}`, ["period", "metric", "value"]);
    return {
      period: int(t.period, `team.${i}.period`, 0, MAX_PERIODS),
      metric: oneOf(t.metric, `team.${i}.metric`, VIDEO_TEAM_NETWORK_METRICS),
      value: num(t.value, `team.${i}.value`, 0, 100_000),
    };
  });
  const droppedTracks = list(r.droppedTracks, "droppedTracks", MAX_FILE_TRACKS).map((x, i) =>
    text(x, `droppedTracks.${i}`, STORE_ID),
  );
  const file = fileOf(r.file);
  if (op === "rewrite") {
    if (
      metrics.length ||
      windows.length ||
      passEdges.length ||
      togetherEdges.length ||
      network.length ||
      team.length
    )
      throw new Refused("a rewrite returns the new file only");
    if (droppedTracks.some((t) => file.trackIds.includes(t)))
      throw new Refused("the rewritten file still holds a dropped track");
  } else if (droppedTracks.length) throw new Refused("a recompute drops nothing");
  return {
    schemaVersion: 1,
    kind: "tracking",
    op,
    ...(runner === undefined ? {} : { runner }),
    ...(gpuSeconds === undefined ? {} : { gpuSeconds }),
    file,
    metrics,
    windows,
    passEdges,
    togetherEdges,
    network,
    team,
    droppedTracks,
  };
}

/** The tracking job's result, checked strictly (see the module comment), or why it is refused. */
export function parseVideoTrackingResult(
  raw: unknown,
): { ok: true; result: VideoTrackingResultV1 } | { ok: false; error: string } {
  try {
    return { ok: true, result: parse(raw) };
  } catch (e) {
    if (e instanceof Refused) return { ok: false, error: e.message };
    throw e;
  }
}

/**
 * The season a match counts in for the aggregates: the academic year from July to June
 * (`2026/27` for a match on 1 September 2026, `2025/26` for one on 15 May 2026), in UTC.
 */
export function videoSeasonKey(at: Date): string {
  const month = at.getUTCMonth(); // 0 = January
  const y = month >= 6 ? at.getUTCFullYear() : at.getUTCFullYear() - 1;
  return `${y}/${String((y + 1) % 100).padStart(2, "0")}`;
}

/** A season key as `videoSeasonKey` writes it. */
export const isVideoSeasonKey = (v: unknown): v is string =>
  typeof v === "string" && /^[0-9]{4}\/[0-9]{2}$/.test(v);
