// Academorix file contract:
// Purpose: the rules of a match's tracking file (ADR 0080 decisions 1 to 3 and 10): which tracks a recompute may report and must not read, what approval and a withdrawal drop, the tracking job's spec and outputs, and when a pending rewrite runs, waits or deletes the file.
// Boundary: pure functions over plain values; no Encore, no database, no network.
// Runtime: encore service (video-analysis), also plain node for tests
// Governing contract: apps/academorix/docs/src/internal/adr/0080-vision-data-platform.md

import type { VideoTrackingResultV1 } from "@academorix/domain";

export const TRACKING_KIND = "tracking";
export const TRACKING_OUTPUT_NAME = "tracking.parquet";
export const RESULT_OUTPUT_NAME = "result.json";
export const BALL = "ball";
/** A rewrite still pending this long after it was asked for deletes the whole file (fail closed). */
export const REWRITE_GRACE_MS = 24 * 3600 * 1000;
/** A rewrite that failed this many times deletes the whole file (fail closed). */
export const MAX_REWRITE_ATTEMPTS = 3;
/** The raw video's retention (pipeline.ts `RAW_RETENTION_MS`): a file with no date of its own goes then. */
export const TRACKING_FALLBACK_RETENTION_MS = 30 * 86_400_000;
/** A recompute is tried at most this many times for one request. */
export const MAX_RECOMPUTE_ATTEMPTS = 3;

export const TRACKING_STATES = ["stored", "rewrite_pending", "deleted"] as const;
export type TrackingState = (typeof TRACKING_STATES)[number];

export const TRACKING_DELETED_REASONS = [
  "retention",
  "rewrite_unavailable",
  "rewrite_overdue",
  "rewrite_failed",
  "replaced",
  "flag_off",
] as const;
export type TrackingDeletedReason = (typeof TRACKING_DELETED_REASONS)[number];

const TRACK_ID = /^t[0-9]{1,6}$/;
const STORE_ID = /^(t[0-9]{1,6}|ball)$/;

/** A sorted, unique list of track ids (the ball included where it is a store id). */
export const sortedIds = (ids: Iterable<string>): string[] =>
  [...new Set([...ids].filter((x) => STORE_ID.test(x)))].sort();

/** One of the match's tracks as the service keeps it. */
export interface TrackFacts {
  trackId: string;
  teamSide: string;
  /** The athlete a coach linked (a link exists only while the athlete is consented). */
  athleteId: string | null;
}

/**
 * The tracks a recompute may report: our side's tracks, minus the drop list; after approval only
 * those linked to an athlete (the rest were excluded and keep no number).
 */
export function keepTracksFor(
  tracks: readonly TrackFacts[],
  ourSide: string,
  approved: boolean,
  drop: readonly string[],
): string[] {
  const dropped = new Set(drop);
  return sortedIds(
    tracks
      .filter((t) => TRACK_ID.test(t.trackId))
      .filter((t) => t.teamSide === ourSide)
      .filter((t) => !approved || t.athleteId !== null)
      .filter((t) => !dropped.has(t.trackId))
      .map((t) => t.trackId),
  );
}

/**
 * What approval drops from the file (decision 3): every track it holds but the ball and our tracks
 * linked to a consented athlete. Opponents, referees and excluded tracks of ours all go.
 */
export function approvalDrops(
  fileTrackIds: readonly string[],
  linkedOurs: readonly string[],
): string[] {
  const keep = new Set([BALL, ...linkedOurs]);
  return sortedIds(fileTrackIds.filter((t) => !keep.has(t)));
}

/** The drop list with more tracks added (sorted, unique). */
export const withDrops = (current: readonly string[], add: readonly string[]): string[] =>
  sortedIds([...current, ...add]);

/** The spec of a rewrite: the file again without `drop`. */
export function rewriteSpec(jobId: string, drop: readonly string[]): Record<string, unknown> {
  return { jobId, op: "rewrite", dropTracks: sortedIds(drop) };
}

export interface RecomputeInput {
  keep: readonly string[];
  drop: readonly string[];
  periods: readonly { index: number; startMs: number; endMs: number }[];
  events: readonly {
    kind: string;
    tMs: number;
    trackId: string | null;
    receiverTrackId: string | null;
    outcome: string | null;
  }[];
  speeds?: {
    highSpeedMps: number;
    sprintMps: number;
    sprintMinS: number;
    involvementRadiusM: number;
  };
}

/** Event kinds the worker reads from the spec (sprints are found again from the positions). */
const SPEC_EVENT_KINDS = ["pass", "shot", "possession", "press", "goal", "save", "set_piece"];
const OUTCOMES = ["complete", "incomplete", "retained", "lost", "shot"];

/**
 * The spec of a recompute: the tracks it may report, the tracks it must not read, the periods and
 * the reviewed events (a track or receiver only when it is one we keep; at most 3000 events).
 */
export function recomputeSpec(jobId: string, input: RecomputeInput): Record<string, unknown> {
  const keep = sortedIds(input.keep).filter((t) => TRACK_ID.test(t));
  const kept = new Set(keep);
  const events = input.events
    .filter((e) => SPEC_EVENT_KINDS.includes(e.kind) && Number.isInteger(e.tMs) && e.tMs >= 0)
    .slice(0, 3000)
    .map((e) => ({
      kind: e.kind,
      tMs: e.tMs,
      ...(e.trackId && kept.has(e.trackId) ? { trackId: e.trackId } : {}),
      ...(e.receiverTrackId && kept.has(e.receiverTrackId)
        ? { receiverTrackId: e.receiverTrackId }
        : {}),
      ...(e.outcome && OUTCOMES.includes(e.outcome) ? { outcome: e.outcome } : {}),
    }));
  return {
    jobId,
    op: "recompute",
    keepTracks: keep,
    dropTracks: sortedIds(input.drop).filter((t) => !kept.has(t)),
    periods: input.periods.map((p) => ({ index: p.index, startMs: p.startMs, endMs: p.endMs })),
    events,
    ...(input.speeds ? { speeds: input.speeds } : {}),
  };
}

/** The op a stored tracking spec asks for, or null for anything else. */
export function specOp(workerSpec: unknown): "recompute" | "rewrite" | null {
  if (typeof workerSpec !== "object" || workerSpec === null || !("op" in workerSpec)) return null;
  return workerSpec.op === "recompute" || workerSpec.op === "rewrite" ? workerSpec.op : null;
}

/** The ids a stored spec lists under a key (keepTracks, dropTracks), or an empty list. */
export function specIds(workerSpec: unknown, key: "keepTracks" | "dropTracks"): string[] {
  if (typeof workerSpec !== "object" || workerSpec === null || !(key in workerSpec)) return [];
  const v: unknown = Reflect.get(workerSpec, key);
  return Array.isArray(v) ? sortedIds(v.filter((x): x is string => typeof x === "string")) : [];
}

/** A match job's stored spec asks for the tracking file. */
export function asksTrackingFile(workerSpec: unknown): boolean {
  if (typeof workerSpec !== "object" || workerSpec === null || !("trackingStore" in workerSpec))
    return false;
  return workerSpec.trackingStore === true;
}

/** The outputs a tracking job may write: the result; a rewrite also the new file. */
export function trackingOutputNames(workerSpec: unknown): Set<string> {
  return specOp(workerSpec) === "rewrite"
    ? new Set([RESULT_OUTPUT_NAME, TRACKING_OUTPUT_NAME])
    : new Set([RESULT_OUTPUT_NAME]);
}

/**
 * Why a rewrite's result is refused, or null: it must be a rewrite that names every track its spec
 * dropped, and the new file must hold none of them.
 */
export function rewriteRefusal(
  result: VideoTrackingResultV1,
  specDrop: readonly string[],
): string | null {
  if (result.op !== "rewrite") return "invalid_result";
  const named = new Set(result.droppedTracks);
  if (specDrop.some((t) => !named.has(t))) return "invalid_result";
  const held = new Set(result.file.trackIds);
  if (specDrop.some((t) => held.has(t))) return "invalid_result";
  return null;
}

/**
 * After a rewrite that dropped `done`: the drop list still owed (tracks a later withdrawal added
 * while it ran) and so the next state.
 */
export function afterRewrite(
  owed: readonly string[],
  done: readonly string[],
): { state: TrackingState; dropTracks: string[] } {
  const finished = new Set(done);
  const left = sortedIds(owed.filter((t) => !finished.has(t)));
  return { state: left.length ? "rewrite_pending" : "stored", dropTracks: left };
}

/** What the tick does with a pending rewrite. */
export type RewriteStep =
  | "submit"
  | "wait"
  | "delete_unavailable"
  | "delete_overdue"
  | "delete_failed";

export function rewriteStep(input: {
  dueAt: Date | null;
  now: Date;
  attempts: number;
  /** A rewrite job is open (queued or running). */
  open: boolean;
  /** This environment can run the Doha CPU job. */
  runnerAvailable: boolean;
}): RewriteStep {
  if (input.dueAt && input.dueAt.getTime() <= input.now.getTime()) return "delete_overdue";
  if (input.open) return "wait";
  if (input.attempts >= MAX_REWRITE_ATTEMPTS) return "delete_failed";
  if (!input.runnerAvailable) return "delete_unavailable";
  return "submit";
}

/** The kept part of a recompute: rows of tracks we may still report; team rows only if nothing changed. */
export function keptRecompute(
  result: VideoTrackingResultV1,
  keepNow: ReadonlySet<string>,
  specKeep: readonly string[],
): {
  metrics: VideoTrackingResultV1["metrics"];
  windows: VideoTrackingResultV1["windows"];
  passEdges: VideoTrackingResultV1["passEdges"];
  togetherEdges: VideoTrackingResultV1["togetherEdges"];
  network: VideoTrackingResultV1["network"];
  team: VideoTrackingResultV1["team"];
  /** The keep set changed while the job ran: team numbers are left out and a new recompute is due. */
  stale: boolean;
} {
  const ok = (t: string) => keepNow.has(t);
  const stale = specKeep.length !== keepNow.size || specKeep.some((t) => !keepNow.has(t));
  return {
    metrics: result.metrics.filter((m) => ok(m.trackId)),
    windows: result.windows.filter((w) => ok(w.trackId)),
    passEdges: result.passEdges.filter((e) => ok(e.fromTrackId) && ok(e.toTrackId)),
    togetherEdges: result.togetherEdges.filter((e) => ok(e.aTrackId) && ok(e.bTrackId)),
    network: stale ? [] : result.network.filter((n) => ok(n.trackId)),
    team: stale ? [] : result.team,
    stale,
  };
}
