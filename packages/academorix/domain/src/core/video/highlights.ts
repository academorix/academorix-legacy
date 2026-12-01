/**
 * Player highlight reels (AI scope wave 2, `video.highlights`; ADR 0041 follow-on). After a coach
 * approves a match analysis, the clip step cuts short clips around one player's moments (the
 * events of their confirmed track), blurs everyone who is not a confirmed, video-consented
 * athlete, and joins the clips into one reel. A coach approves each reel before the player's
 * family sees it.
 *
 * Pure rules shared by the service (`services/academorix/coaching/video-analysis/highlights*.ts`), the apps
 * and, field for field, the Python clip step (`workers/academorix/vision-worker/src/worker/clips.py`):
 *
 * - which events make a clip and how long each clip runs (`planHighlightClips`);
 * - who stays visible: only tracks a coach confirmed to an athlete with a current video consent;
 *   every other person in the picture is blurred, fail closed (`highlightPeople`);
 * - the job spec handed to the clip step and the result it hands back, both strict, so the step
 *   never receives an athlete id or a name and never returns a face, a frame or an extra field;
 * - the result check: a result that left anyone visible who was not on the keep list is refused
 *   (`checkHighlightResult`);
 * - how long an approved reel is kept (`highlightRetentionUntil`).
 */
import { z } from "zod";

import { VIDEO_FAMILY_CONFIDENCE } from "./result-schema";

export const HIGHLIGHT_SCHEMA_VERSION = 1 as const;

/** What a clip shows. `goal` and `save` are taken as soon as the events stage emits them. */
export const HIGHLIGHT_KINDS = ["goal", "save", "shot", "touch", "run"] as const;
export type HighlightKind = (typeof HIGHLIGHT_KINDS)[number];

/** Event kind (the analysis result) → clip kind. Kinds not listed never make a clip. */
export const HIGHLIGHT_KIND_OF_EVENT: Readonly<Record<string, HighlightKind>> = {
  goal: "goal",
  save: "save",
  shot: "shot",
  pass: "touch",
  possession: "touch",
  sprint: "run",
};

/** Lead-in and follow-through around the event time, in ms, and the pick order. */
export const HIGHLIGHT_WINDOWS: Readonly<
  Record<HighlightKind, { beforeMs: number; afterMs: number; priority: number }>
> = {
  goal: { beforeMs: 6000, afterMs: 4000, priority: 5 },
  save: { beforeMs: 4000, afterMs: 3000, priority: 4 },
  shot: { beforeMs: 4000, afterMs: 3000, priority: 3 },
  run: { beforeMs: 2000, afterMs: 3000, priority: 2 },
  touch: { beforeMs: 2500, afterMs: 2500, priority: 1 },
};

/** At most this many clips per reel, and at most this long in total. */
export const HIGHLIGHT_MAX_CLIPS = 10;
export const HIGHLIGHT_MAX_REEL_MS = 90_000;
/** Two windows closer than this are joined into one clip. */
export const HIGHLIGHT_JOIN_GAP_MS = 1000;
/** A reel is kept this long when the season has no end date (or ends implausibly late). */
export const HIGHLIGHT_DEFAULT_KEEP_DAYS = 365;
export const HIGHLIGHT_MAX_KEEP_DAYS = 400;

export interface HighlightEventInput {
  kind: string;
  tMs: number;
  trackId: string | null;
  confidence: number;
}

export interface PlannedClip {
  kind: HighlightKind;
  /** The event the clip is built around (the strongest when windows were joined). */
  eventTMs: number;
  startMs: number;
  endMs: number;
}

/**
 * The clips of one player's reel: their track's confident events of a clip kind, a window around
 * each, joined when they overlap, the strongest kept up to the clip and length caps, in match
 * order. No event of theirs at or above the family confidence → no clips (no reel).
 */
export function planHighlightClips(
  events: readonly HighlightEventInput[],
  trackId: string,
  durationS: number,
): PlannedClip[] {
  const endOfVideo = Math.max(0, Math.round(durationS * 1000));
  const windows: (PlannedClip & { priority: number; confidence: number })[] = [];
  for (const e of events) {
    if (e.trackId !== trackId || e.confidence < VIDEO_FAMILY_CONFIDENCE) continue;
    const kind = HIGHLIGHT_KIND_OF_EVENT[e.kind];
    if (!kind) continue;
    const w = HIGHLIGHT_WINDOWS[kind];
    const startMs = Math.max(0, e.tMs - w.beforeMs);
    const endMs = Math.min(endOfVideo, e.tMs + w.afterMs);
    if (endMs <= startMs) continue;
    windows.push({
      kind,
      eventTMs: e.tMs,
      startMs,
      endMs,
      priority: w.priority,
      confidence: e.confidence,
    });
  }
  windows.sort((a, b) => a.startMs - b.startMs);
  const joined: typeof windows = [];
  for (const w of windows) {
    const last = joined[joined.length - 1];
    if (last && w.startMs <= last.endMs + HIGHLIGHT_JOIN_GAP_MS) {
      last.endMs = Math.max(last.endMs, w.endMs);
      if (
        w.priority > last.priority ||
        (w.priority === last.priority && w.confidence > last.confidence)
      ) {
        last.kind = w.kind;
        last.eventTMs = w.eventTMs;
        last.priority = w.priority;
        last.confidence = w.confidence;
      }
    } else joined.push({ ...w });
  }
  const picked: typeof windows = [];
  let total = 0;
  for (const w of [...joined].sort(
    (a, b) => b.priority - a.priority || b.confidence - a.confidence || a.startMs - b.startMs,
  )) {
    if (picked.length >= HIGHLIGHT_MAX_CLIPS) break;
    const len = w.endMs - w.startMs;
    if (total + len > HIGHLIGHT_MAX_REEL_MS) continue;
    picked.push(w);
    total += len;
  }
  return picked
    .sort((a, b) => a.startMs - b.startMs)
    .map(({ kind, eventTMs, startMs, endMs }) => ({ kind, eventTMs, startMs, endMs }));
}

export interface LinkedTrack {
  trackId: string;
  athleteId: string;
}

/**
 * Who stays visible in a player's reel (fail closed). A reel exists only for a featured athlete
 * with a current video consent on a confirmed track. Visible: tracks a coach confirmed to an
 * athlete whose video consent stands now. Everyone else in the picture — the other team, the
 * referee, unconfirmed tracks, consented players nobody confirmed, people the tracker never
 * matched — is blurred by the clip step.
 */
export function highlightPeople(o: {
  featuredAthleteId: string;
  linked: readonly LinkedTrack[];
  consented: ReadonlySet<string>;
}): {
  deliverable: boolean;
  featuredTrackId: string | null;
  keepTrackIds: string[];
  visibleAthleteIds: string[];
} {
  const featured = o.linked.find((t) => t.athleteId === o.featuredAthleteId) ?? null;
  if (!featured || !o.consented.has(o.featuredAthleteId))
    return { deliverable: false, featuredTrackId: null, keepTrackIds: [], visibleAthleteIds: [] };
  const keep = o.linked.filter((t) => o.consented.has(t.athleteId));
  return {
    deliverable: true,
    featuredTrackId: featured.trackId,
    keepTrackIds: [...new Set(keep.map((t) => t.trackId))].sort(),
    visibleAthleteIds: [...new Set(keep.map((t) => t.athleteId))].sort(),
  };
}

/**
 * A reel may reach the family only while the featured athlete and every athlete left visible in
 * it still have their video consent (re-checked at approval and at every family read).
 */
export function highlightDeliverable(
  people: readonly { athleteId: string }[],
  featuredAthleteId: string,
  consented: ReadonlySet<string>,
): boolean {
  if (!consented.has(featuredAthleteId)) return false;
  return people.every((p) => consented.has(p.athleteId));
}

// --- the clip step's contract ------------------------------------------------------------------

const trackId = z.string().regex(/^t[0-9]{1,6}$/, "a track id is t followed by digits");
const recordId = z.string().min(3).max(64);
const ms = z
  .number()
  .int()
  .min(0)
  .max(4 * 3600 * 1000);

export const HighlightClipSpecV1 = z
  .object({ clipId: recordId, kind: z.enum(HIGHLIGHT_KINDS), startMs: ms, endMs: ms })
  .strict()
  .refine((c) => c.endMs > c.startMs, "a clip ends after it starts");

export const HighlightReelSpecV1 = z
  .object({
    reelId: recordId,
    featuredTrackId: trackId,
    /** Tracks left unblurred: confirmed to a video-consented athlete. Everyone else is blurred. */
    keepTrackIds: z.array(trackId).max(80),
    clips: z.array(HighlightClipSpecV1).min(1).max(HIGHLIGHT_MAX_CLIPS),
  })
  .strict()
  .refine((r) => r.keepTrackIds.includes(r.featuredTrackId), "the featured track is kept");

/** What the service hands the clip step: never an athlete id, a name or a URL. */
export const HighlightJobSpecV1 = z
  .object({
    schemaVersion: z.literal(HIGHLIGHT_SCHEMA_VERSION),
    jobId: recordId,
    /** The private object key of the raw match video (never a URL). */
    objectKey: z.string().min(1).max(256),
    blur: z
      .object({
        /** A blurred box over each person who is not kept, padded by this share of its size. */
        mode: z.literal("box"),
        padRatio: z.number().min(0).max(1),
        /** A moment the tracker has no boxes for is blurred as a whole picture. */
        wholePictureWithoutBoxes: z.literal(true),
      })
      .strict(),
    reels: z.array(HighlightReelSpecV1).min(1).max(40),
  })
  .strict();
export type HighlightJobSpecV1 = z.infer<typeof HighlightJobSpecV1>;

export const HighlightClipResultV1 = z
  .object({
    clipId: recordId,
    durationMs: ms,
    sizeBytes: z.number().int().min(1),
    /** Tracks seen in the clip and blurred. */
    blurredTrackIds: z.array(trackId).max(80),
    /** Tracks seen in the clip and left visible (must all be on the keep list). */
    unblurredTrackIds: z.array(trackId).max(80),
    /** People in the picture the tracker matched to no track: always blurred. */
    untrackedBlurred: z.number().int().min(0),
    /** Moments without boxes, blurred as a whole picture. */
    wholePictureBlurs: z.number().int().min(0),
  })
  .strict();

export const HighlightResultV1 = z
  .object({
    schemaVersion: z.literal(HIGHLIGHT_SCHEMA_VERSION),
    // "cloudrun": the Doha CPU job (ADR 0073 decision 13); its seconds are CPU seconds.
    // "cloudrun-gpu": the EU GPU job or its US fallback (ADR 0073 addendum).
    runner: z.enum(["fake", "batch", "cloudrun", "cloudrun-gpu"]),
    gpuSeconds: z
      .number()
      .int()
      .min(0)
      .max(24 * 3600),
    reels: z
      .array(
        z
          .object({
            reelId: recordId,
            durationMs: ms,
            sizeBytes: z.number().int().min(1),
            clips: z.array(HighlightClipResultV1).max(HIGHLIGHT_MAX_CLIPS),
          })
          .strict(),
      )
      .max(40),
  })
  .strict();
export type HighlightResultV1 = z.infer<typeof HighlightResultV1>;

/**
 * Check a clip step result against the spec it answers (never throws): every reel and clip of the
 * spec is there and nothing else, and no clip left anyone visible who was not on that reel's keep
 * list. A result that fails is refused whole: nothing of it reaches a family.
 */
export function checkHighlightResult(
  spec: HighlightJobSpecV1,
  raw: unknown,
): { ok: true; result: HighlightResultV1 } | { ok: false; error: string } {
  const parsed = HighlightResultV1.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return {
      ok: false,
      error: first ? `${first.path.join(".") || "result"}: ${first.message}` : "invalid result",
    };
  }
  const r = parsed.data;
  const byReel = new Map(r.reels.map((x) => [x.reelId, x]));
  if (byReel.size !== r.reels.length || r.reels.length !== spec.reels.length)
    return { ok: false, error: "reels: not the reels that were asked for" };
  for (const s of spec.reels) {
    const got = byReel.get(s.reelId);
    if (!got) return { ok: false, error: `reels: ${s.reelId} missing` };
    const clips = new Map(got.clips.map((c) => [c.clipId, c]));
    if (clips.size !== got.clips.length || got.clips.length !== s.clips.length)
      return { ok: false, error: `reels.${s.reelId}: not the clips that were asked for` };
    const keep = new Set(s.keepTrackIds);
    for (const c of s.clips) {
      const out = clips.get(c.clipId);
      if (!out) return { ok: false, error: `reels.${s.reelId}: clip ${c.clipId} missing` };
      const shown = out.unblurredTrackIds.find((t) => !keep.has(t));
      if (shown)
        return { ok: false, error: `reels.${s.reelId}: ${shown} was left visible but is not kept` };
      if (out.blurredTrackIds.includes(s.featuredTrackId))
        return { ok: false, error: `reels.${s.reelId}: the featured player was blurred` };
    }
  }
  return { ok: true, result: r };
}

/**
 * How long an approved reel is kept: until the end of the competition's season (its end date),
 * or a year after kick-off when the season has no end date or ends more than 400 days on.
 */
export function highlightRetentionUntil(kickOff: Date, seasonEndsOn: string | null): Date {
  const fallback = new Date(kickOff.getTime() + HIGHLIGHT_DEFAULT_KEEP_DAYS * 86_400_000);
  if (!seasonEndsOn || !/^\d{4}-\d{2}-\d{2}$/.test(seasonEndsOn)) return fallback;
  const end = new Date(`${seasonEndsOn}T23:59:59.000Z`);
  if (Number.isNaN(end.getTime())) return fallback;
  const max = kickOff.getTime() + HIGHLIGHT_MAX_KEEP_DAYS * 86_400_000;
  if (end.getTime() <= kickOff.getTime() || end.getTime() > max) return fallback;
  return end;
}

/** A reel's life: cut → waiting for the coach → shared with the family (or not). */
export const HIGHLIGHT_REEL_STATUSES = [
  "cutting",
  "pending_approval",
  "approved",
  "rejected",
  "withdrawn",
  "failed",
] as const;
export type HighlightReelStatus = (typeof HIGHLIGHT_REEL_STATUSES)[number];
