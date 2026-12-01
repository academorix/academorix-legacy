/**
 * Video analysis result, version 1 (phase 5a, ADR 0041): what one analysis job hands back to
 * `services/vision/video-analysis` (`POST /internal/video/jobs/:id/result`). The Python worker
 * (`workers/vision/video-analysis/src/worker/schema.py`) mirrors this schema field for field, and both sides
 * are tested against the same fixture (`fixtures/result-v1.json`).
 *
 * What a result may hold, by design:
 * - tracks: a worker-local track id, team side, role, the shirt number read by OCR (with its
 *   confidence), how many frames it was seen in, and its average pitch position in metres;
 * - events: kind, time, the track (or none), pitch position, confidence;
 * - per-track metrics: a closed list of metric keys, each with its confidence.
 *
 * What it never holds: frames, images, crops, face data, appearance embeddings or athlete ids.
 * Every object is `.strict()`, so a field outside this list (a `faceEmbedding`, a `crop`) makes
 * the whole result invalid. Who a track is stays a coach's decision in the service.
 */
import { z } from "../zod";

export const VIDEO_RESULT_SCHEMA_VERSION = 1 as const;

export const VIDEO_TEAM_SIDES = ["home", "away", "unknown"] as const;
export type VideoTeamSide = (typeof VIDEO_TEAM_SIDES)[number];

export const VIDEO_TRACK_ROLES = ["player", "goalkeeper", "referee"] as const;
export type VideoTrackRole = (typeof VIDEO_TRACK_ROLES)[number];

/**
 * Event kinds the rule-based events stage emits (rules first; learned models later, ADR 0041).
 * `goal` and `save` are guesses a coach confirms before they count (goals-saves.ts, G-10);
 * `press` and `set_piece` are heuristic guesses too, capped below the family floor and listed for
 * a coach's check (match-data.ts, ACA-2829).
 */
export const VIDEO_EVENT_KINDS = [
  "sprint",
  "pass",
  "shot",
  "possession",
  "press",
  "goal",
  "save",
  "set_piece",
] as const;
export type VideoEventKind = (typeof VIDEO_EVENT_KINDS)[number];

/**
 * Per-player metrics. Units are in the key; display words come from `sport(key)` /
 * `terminology()` in the apps, never from this list.
 */
export const VIDEO_METRICS = [
  "distance_m",
  "high_speed_distance_m",
  "top_speed_mps",
  "sprints",
  "passes",
  "shots",
  // Goals and saves (G-10): the worker's count is a guess below the family floor; at approval the
  // service counts them again from the events a coach confirmed (goals-saves.ts).
  "goals",
  "saves",
  // Player stats from video (`video.analysis.playerStats`): time on the pitch and how often the
  // player was the one nearest the ball (an involvement).
  "minutes_on_pitch",
  "involvements",
] as const;
export type VideoMetricKey = (typeof VIDEO_METRICS)[number];

/**
 * The metrics `video.analysis.playerStats` adds. With that flag off the service drops them (and
 * every heat map) at ingest, so nothing new is stored, shown or sent to development.
 */
export const VIDEO_PLAYER_STATS_METRICS: readonly VideoMetricKey[] = [
  "minutes_on_pitch",
  "involvements",
];

/**
 * Match data (`video.analysis.matchData`, ACA-2829). Every name below is closed: the sport's words
 * come from the apps' catalogs, never from this file.
 *
 * - a set piece's type; which of them the pipeline looks for is the sport's (`sportMatchData(key)`);
 * - what happened to a pass (`complete` / `incomplete`) or to a set piece (`retained` / `lost` /
 *   `shot`), by the rule that follows the ball after it;
 * - where a pass went relative to the taking team's attacking direction.
 */
export const VIDEO_SET_PIECE_TYPES = [
  "corner",
  "free_kick",
  "throw_in",
  "penalty",
  "goal_kick",
  "kick_off",
] as const;
export type VideoSetPieceType = (typeof VIDEO_SET_PIECE_TYPES)[number];

export const VIDEO_EVENT_OUTCOMES = ["complete", "incomplete", "retained", "lost", "shot"] as const;
export type VideoEventOutcome = (typeof VIDEO_EVENT_OUTCOMES)[number];
/** The outcomes a pass can have; the others belong to a set piece. */
export const VIDEO_PASS_OUTCOMES: readonly VideoEventOutcome[] = ["complete", "incomplete"];

export const VIDEO_PASS_DIRECTIONS = ["forward", "backward", "lateral"] as const;
export type VideoPassDirection = (typeof VIDEO_PASS_DIRECTIONS)[number];

/** A match holds at most this many periods (halves, quarters, sets); 0 in a metric means the whole match. */
export const VIDEO_MAX_PERIODS = 8;
export const VIDEO_PERIOD_SOURCES = ["spec", "detected"] as const;

/**
 * The per-player numbers kept per period (and for the whole match, period 0). They are the
 * pipeline's own analytics data: separate from `VIDEO_METRICS`, which are the numbers a coach
 * approves into development, so nothing here ever becomes a reading or reaches a family on its
 * own.
 */
export const VIDEO_PERIOD_METRICS = [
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
export type VideoPeriodMetricKey = (typeof VIDEO_PERIOD_METRICS)[number];

/** Heat map grid bounds (cells across the pitch length x across its width). */
export const VIDEO_HEATMAP_MAX_COLS = 24;
export const VIDEO_HEATMAP_MAX_ROWS = 16;

const confidence = z.number().check(z.gte(0), z.lte(1));
const metres = z.number().check(z.gte(-10), z.lte(200));
const trackId = z.string().check(z.regex(/^t[0-9]{1,6}$/, "a track id is t followed by digits"));

export const VideoTrackV1 = z.strictObject({
  trackId,
  teamSide: z.enum(VIDEO_TEAM_SIDES),
  role: z.enum(VIDEO_TRACK_ROLES),
  shirtNumber: z.nullable(z.number().check(z.int(), z.gte(0), z.lte(99))),
  shirtNumberConfidence: confidence,
  framesSeen: z.number().check(z.int(), z.gte(0)),
  avgXM: metres,
  avgYM: metres,
});
export type VideoTrackV1 = z.output<typeof VideoTrackV1>;

/**
 * One event. The first six fields are the original v1 event. The rest are match data
 * (`video.analysis.matchData`), all optional and absent from results made without it:
 *
 * - `side`: the acting track's team side (home / away / unknown), so a figure can be split us
 *   against them; the service turns it into ours / theirs. An opponent's event stays anonymous (no
 *   track is kept for it at ingest);
 * - `period`: the half / quarter the event falls in (1-based), from `periods`;
 * - a pass: `receiverTrackId` (a team-mate; never an opponent: an incomplete pass has none),
 *   `endXM` / `endYM` (where the ball went), `direction` against the team's attacking direction,
 *   `outcome` complete / incomplete;
 * - a set piece: `setPiece` (its type) and `outcome` retained / lost / shot;
 * - a press: `pressers` (how many players closed the ball carrier down);
 * - `detailConfidence`: the confidence of the match-data fields above (the event's own
 *   `confidence` is for the event itself), never higher than `confidence`.
 */
export const VideoEventV1 = z
  .strictObject({
    kind: z.enum(VIDEO_EVENT_KINDS),
    tMs: z.number().check(z.int(), z.gte(0)),
    trackId: z.nullable(trackId),
    xM: metres,
    yM: metres,
    confidence,
    side: z.optional(z.enum(VIDEO_TEAM_SIDES)),
    period: z.optional(z.number().check(z.int(), z.gte(1), z.lte(VIDEO_MAX_PERIODS))),
    receiverTrackId: z.optional(trackId),
    endXM: z.optional(metres),
    endYM: z.optional(metres),
    direction: z.optional(z.enum(VIDEO_PASS_DIRECTIONS)),
    outcome: z.optional(z.enum(VIDEO_EVENT_OUTCOMES)),
    setPiece: z.optional(z.enum(VIDEO_SET_PIECE_TYPES)),
    pressers: z.optional(z.number().check(z.int(), z.gte(1), z.lte(11))),
    detailConfidence: z.optional(confidence),
  })
  .check(
    z.superRefine((e, ctx) => {
      const bad = (message: string, path: string) =>
        ctx.addIssue({ code: "custom", message, path: [path] });
      const pass = e.kind === "pass";
      if (!pass && e.receiverTrackId !== undefined)
        bad("only a pass has a receiver", "receiverTrackId");
      if (!pass && e.direction !== undefined) bad("only a pass has a direction", "direction");
      if (!pass && (e.endXM !== undefined || e.endYM !== undefined))
        bad("only a pass has an end point", "endXM");
      if ((e.endXM === undefined) !== (e.endYM === undefined))
        bad("an end point is both endXM and endYM, or neither", "endXM");
      if (e.outcome !== undefined) {
        const passOutcome = VIDEO_PASS_OUTCOMES.includes(e.outcome);
        if (pass && !passOutcome) bad("a pass is complete or incomplete", "outcome");
        else if (e.kind === "set_piece" && passOutcome)
          bad("a set piece is retained, lost or shot", "outcome");
        else if (!pass && e.kind !== "set_piece")
          bad("only a pass or a set piece has an outcome", "outcome");
      }
      if (e.kind === "set_piece" && e.setPiece === undefined)
        bad("a set piece names its type", "setPiece");
      if (e.kind !== "set_piece" && e.setPiece !== undefined)
        bad("only a set piece has a type", "setPiece");
      if (e.kind !== "press" && e.pressers !== undefined)
        bad("only a press has pressers", "pressers");
      if (e.receiverTrackId !== undefined && e.outcome === "incomplete")
        bad(
          "an incomplete pass has no receiver (the other side stays anonymous)",
          "receiverTrackId",
        );
      if (e.receiverTrackId !== undefined && e.receiverTrackId === e.trackId)
        bad("a pass is not to its own passer", "receiverTrackId");
      if (e.detailConfidence !== undefined && e.detailConfidence > e.confidence)
        bad("the detail is never more certain than the event", "detailConfidence");
    }),
  );
export type VideoEventV1 = z.output<typeof VideoEventV1>;

/**
 * A stretch of the video (a half, a quarter): where it starts and ends in video time. `source`
 * says whether the job was told (a coach's marks) or the worker found the break by itself; a
 * detected one carries the confidence of that finding and waits for a coach to confirm.
 */
export const VideoPeriodV1 = z
  .strictObject({
    index: z.number().check(z.int(), z.gte(1), z.lte(VIDEO_MAX_PERIODS)),
    startMs: z.number().check(z.int(), z.gte(0)),
    endMs: z.number().check(z.int(), z.gte(1)),
    source: z.enum(VIDEO_PERIOD_SOURCES),
    confidence,
  })
  .check(
    z.superRefine((p, ctx) => {
      if (p.endMs <= p.startMs)
        ctx.addIssue({ code: "custom", message: "a period ends after it starts", path: ["endMs"] });
    }),
  );
export type VideoPeriodV1 = z.output<typeof VideoPeriodV1>;

/**
 * One per-player number for one period (`period` 1..n) or the whole match (`period` 0), with its
 * confidence. Our side's tracks only once stored.
 */
export const VideoPeriodMetricV1 = z.strictObject({
  trackId,
  period: z.number().check(z.int(), z.gte(0), z.lte(VIDEO_MAX_PERIODS)),
  metric: z.enum(VIDEO_PERIOD_METRICS),
  value: z.number().check(z.gte(0), z.lte(100_000)),
  confidence,
});
export type VideoPeriodMetricV1 = z.output<typeof VideoPeriodMetricV1>;

export const VideoPlayerMetricV1 = z.strictObject({
  trackId,
  metric: z.enum(VIDEO_METRICS),
  value: z.number().check(z.gte(0), z.lte(100_000)),
  confidence,
});
export type VideoPlayerMetricV1 = z.output<typeof VideoPlayerMetricV1>;

/**
 * Where a track spent its time: a `cols` x `rows` grid over the pitch (x along the length, y along
 * the width, row-major from the pitch origin), each cell the per-mille share of the track's
 * observed time (0..1000). Positions only, never an image.
 */
export const VideoHeatmapV1 = z.strictObject({
  trackId,
  cols: z.number().check(z.int(), z.gte(2), z.lte(VIDEO_HEATMAP_MAX_COLS)),
  rows: z.number().check(z.int(), z.gte(2), z.lte(VIDEO_HEATMAP_MAX_ROWS)),
  cells: z
    .array(z.number().check(z.int(), z.gte(0), z.lte(1000)))
    .check(z.maxLength(VIDEO_HEATMAP_MAX_COLS * VIDEO_HEATMAP_MAX_ROWS)),
});
export type VideoHeatmapV1 = z.output<typeof VideoHeatmapV1>;

/**
 * "Open this moment in Coach Studio" (`video.studioMoment`): where a track (or the ball, id
 * `"ball"`) was every `stepMs` from the start of the video, as flat x, y pairs in metres, a null
 * pair while unseen. Positions only, never an image. The job spec asks for paths only while the
 * academy's flag is on, and the service drops them at ingest while it is off.
 */
export const VIDEO_PATH_BALL = "ball" as const;
export const VIDEO_PATH_MIN_STEP_MS = 500;
export const VIDEO_PATH_MAX_STEP_MS = 60_000;
export const VIDEO_PATH_MAX_POINTS = 28_800;

export const VideoPathV1 = z
  .strictObject({
    trackId: z.union([trackId, z.literal(VIDEO_PATH_BALL)]),
    stepMs: z.number().check(z.int(), z.gte(VIDEO_PATH_MIN_STEP_MS), z.lte(VIDEO_PATH_MAX_STEP_MS)),
    xy: z.array(z.nullable(metres)).check(z.maxLength(2 * VIDEO_PATH_MAX_POINTS)),
  })
  .check(
    z.superRefine((p, ctx) => {
      if (p.xy.length % 2)
        ctx.addIssue({ code: "custom", message: "a path's xy comes in x, y pairs", path: ["xy"] });
      for (let i = 0; i + 1 < p.xy.length; i += 2)
        if ((p.xy[i] === null) !== (p.xy[i + 1] === null)) {
          ctx.addIssue({
            code: "custom",
            message: "a path point is both null or both set",
            path: ["xy", i],
          });
          break;
        }
    }),
  );
export type VideoPathV1 = z.output<typeof VideoPathV1>;

export const VideoResultV1 = z
  .strictObject({
    schemaVersion: z.literal(VIDEO_RESULT_SCHEMA_VERSION),
    /**
     * Which runner produced it: the local fake, the local RF-DETR worker (`video.analysis.runner`
     * = "rfdetr", a developer machine only before the video DPIA), the superseded GPU batch runner,
     * the CPU Cloud Run job in GCP me-central1 ("cloudrun", ADR 0073; its seconds are CPU seconds,
     * metered in `gpuSeconds` the same way), or the GPU Cloud Run job in the EU or its US fallback
     * ("cloudrun-gpu", ADR 0073 addendum).
     */
    runner: z.enum(["fake", "rfdetr", "batch", "cloudrun", "cloudrun-gpu"]),
    model: z.strictObject({
      detector: z.string().check(z.minLength(1), z.maxLength(80)),
      tracker: z.string().check(z.minLength(1), z.maxLength(80)),
      version: z.string().check(z.minLength(1), z.maxLength(40)),
    }),
    durationS: z.number().check(z.int(), z.gte(1), z.lte(4 * 3600)),
    fps: z.number().check(z.gte(1), z.lte(60)),
    /** GPU seconds the job used; metered into credits (`video.analysis`). */
    gpuSeconds: z.number().check(z.int(), z.gte(0), z.lte(24 * 3600)),
    pitch: z.strictObject({
      lengthM: z.number().check(z.gte(10), z.lte(150)),
      widthM: z.number().check(z.gte(5), z.lte(100)),
    }),
    tracks: z.array(VideoTrackV1).check(z.maxLength(80)),
    events: z.array(VideoEventV1).check(z.maxLength(20_000)),
    metrics: z.array(VideoPlayerMetricV1).check(z.maxLength(2_000)),
    /** Per-track heat maps (player stats); absent from results made before them. */
    heatmaps: z.optional(z.array(VideoHeatmapV1).check(z.maxLength(80))),
    /** Sampled positions per track and the ball (`video.studioMoment`); absent unless asked for. */
    paths: z.optional(z.array(VideoPathV1).check(z.maxLength(81))),
    /** Halves / quarters (`video.analysis.matchData`); absent unless asked for. */
    periods: z.optional(z.array(VideoPeriodV1).check(z.maxLength(VIDEO_MAX_PERIODS))),
    /** Per-player numbers per period and for the whole match (`video.analysis.matchData`). */
    periodMetrics: z.optional(z.array(VideoPeriodMetricV1).check(z.maxLength(6_000))),
  })
  .check(
    z.superRefine((r, ctx) => {
      const ids = new Set<string>();
      for (const t of r.tracks) {
        if (ids.has(t.trackId))
          ctx.addIssue({
            code: "custom",
            message: `duplicate track ${t.trackId}`,
            path: ["tracks"],
          });
        ids.add(t.trackId);
      }
      for (const e of r.events)
        if (e.trackId !== null && !ids.has(e.trackId))
          ctx.addIssue({
            code: "custom",
            message: `event names unknown track ${e.trackId}`,
            path: ["events"],
          });
      for (const m of r.metrics)
        if (!ids.has(m.trackId))
          ctx.addIssue({
            code: "custom",
            message: `metric names unknown track ${m.trackId}`,
            path: ["metrics"],
          });
      for (const h of r.heatmaps ?? []) {
        if (!ids.has(h.trackId))
          ctx.addIssue({
            code: "custom",
            message: `heat map names unknown track ${h.trackId}`,
            path: ["heatmaps"],
          });
        if (h.cells.length !== h.cols * h.rows)
          ctx.addIssue({
            code: "custom",
            message: "a heat map has cols x rows cells",
            path: ["heatmaps"],
          });
      }
      const pathIds = new Set<string>();
      for (const p of r.paths ?? []) {
        if (p.trackId !== VIDEO_PATH_BALL && !ids.has(p.trackId))
          ctx.addIssue({
            code: "custom",
            message: `path names unknown track ${p.trackId}`,
            path: ["paths"],
          });
        if (pathIds.has(p.trackId))
          ctx.addIssue({ code: "custom", message: `duplicate path ${p.trackId}`, path: ["paths"] });
        pathIds.add(p.trackId);
        if (p.xy.length && (p.xy.length / 2 - 1) * p.stepMs > r.durationS * 1000)
          ctx.addIssue({
            code: "custom",
            message: "a path runs past the end of the video",
            path: ["paths"],
          });
      }
      for (const e of r.events)
        if (e.tMs > r.durationS * 1000)
          ctx.addIssue({
            code: "custom",
            message: "event after the end of the video",
            path: ["events"],
          });
      const sideOf = new Map(r.tracks.map((t) => [t.trackId, t.teamSide]));
      const periods = r.periods ?? [];
      let previousEnd = 0;
      periods.forEach((p, i) => {
        if (p.index !== i + 1)
          ctx.addIssue({
            code: "custom",
            message: "periods are numbered 1, 2, 3 in order",
            path: ["periods", i],
          });
        if (p.startMs < previousEnd)
          ctx.addIssue({
            code: "custom",
            message: "periods do not overlap",
            path: ["periods", i],
          });
        if (p.endMs > r.durationS * 1000)
          ctx.addIssue({
            code: "custom",
            message: "a period runs past the end of the video",
            path: ["periods", i],
          });
        previousEnd = p.endMs;
      });
      for (const e of r.events) {
        if (e.period !== undefined && e.period > periods.length)
          ctx.addIssue({
            code: "custom",
            message: `event names unknown period ${e.period}`,
            path: ["events"],
          });
        if (e.receiverTrackId !== undefined) {
          if (!ids.has(e.receiverTrackId))
            ctx.addIssue({
              code: "custom",
              message: `pass names unknown receiver ${e.receiverTrackId}`,
              path: ["events"],
            });
          else if (e.trackId !== null && sideOf.get(e.receiverTrackId) !== sideOf.get(e.trackId))
            ctx.addIssue({
              code: "custom",
              message: "a pass is received by a team-mate",
              path: ["events"],
            });
        }
        if (e.side !== undefined && e.trackId !== null && sideOf.get(e.trackId) !== e.side)
          ctx.addIssue({
            code: "custom",
            message: "an event's side is its track's side",
            path: ["events"],
          });
      }
      const seen = new Set<string>();
      for (const m of r.periodMetrics ?? []) {
        if (!ids.has(m.trackId))
          ctx.addIssue({
            code: "custom",
            message: `period metric names unknown track ${m.trackId}`,
            path: ["periodMetrics"],
          });
        if (m.period > periods.length)
          ctx.addIssue({
            code: "custom",
            message: `period metric names unknown period ${m.period}`,
            path: ["periodMetrics"],
          });
        const key = `${m.trackId}|${m.period}|${m.metric}`;
        if (seen.has(key))
          ctx.addIssue({
            code: "custom",
            message: `duplicate period metric ${key}`,
            path: ["periodMetrics"],
          });
        seen.add(key);
      }
    }),
  );
export type VideoResultV1 = z.output<typeof VideoResultV1>;

/** Parse an untrusted result; `{ ok: false, error }` names the first problem (never throws). */
export function parseVideoResult(
  raw: unknown,
): { ok: true; result: VideoResultV1 } | { ok: false; error: string } {
  const r = VideoResultV1.safeParse(raw);
  if (r.success) return { ok: true, result: r.data };
  const first = r.error.issues[0];
  return {
    ok: false,
    error: first ? `${first.path.join(".") || "result"}: ${first.message}` : "invalid result",
  };
}

/**
 * The confidence below which a measured number never reaches a family (ADR 0041 rule 4). The
 * coach sees every number with its confidence; development receives only numbers at or above it.
 */
export const VIDEO_FAMILY_CONFIDENCE = 0.7;

/** Whether a measured value may be shown to a family / sent to development. */
export const videoConfident = (confidenceValue: number): boolean =>
  confidenceValue >= VIDEO_FAMILY_CONFIDENCE;
