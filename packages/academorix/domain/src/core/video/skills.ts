/**
 * Skills challenges counted from a phone video (AI scope wave 2; flag `video.skillsChallenges`).
 * A coach sets a challenge for a team, a guardian (or an adult athlete) records a short clip, the
 * video worker counts or times it from body keypoints and the ball (RTMPose, Apache-2.0; no face
 * data), and the result goes on the athlete's progress and the team's leaderboard.
 *
 * This module is the shared contract: the challenge catalogue per sport (read through `sport()`),
 * the worker's result schema (`SkillResultV1`, mirrored by
 * `workers/academorix/vision-worker/src/worker/skills/schema.py`), ranking, and the leaderboard privacy rule.
 * The service (`services/academorix/coaching/video-analysis/skills-*.ts`) applies the rules; the apps only
 * show what the server answers.
 */
import { z } from "../zod";

import { sport, type SportKey } from "../sports/sports";

// --- the catalogue ------------------------------------------------------------------------------

/** How the worker scores a clip (one counter per kind of skill, sport-agnostic). */
export const SKILL_COUNTERS = ["keepups", "bounces", "wall_passes", "course_time"] as const;
export type SkillCounter = (typeof SKILL_COUNTERS)[number];

/** The challenge kinds a coach can pick from. Which ones a sport offers is `skillChallengesFor`. */
export const SKILL_CHALLENGE_KINDS = [
  "keepups",
  "wall_passes_30s",
  "cone_dribble",
  "bounces_30s",
] as const;
export type SkillChallengeKind = (typeof SKILL_CHALLENGE_KINDS)[number];

export interface SkillChallengeDef {
  kind: SkillChallengeKind;
  counter: SkillCounter;
  /** A count (touches, passes) or a time in seconds. */
  unit: "count" | "s";
  /** Which result is better: more touches, or a faster time. */
  better: "higher" | "lower";
  /** Counted inside this window from the first touch (wall passes in 30 s); null = whole clip. */
  windowS: number | null;
}

export const SKILL_CHALLENGES: Readonly<Record<SkillChallengeKind, SkillChallengeDef>> = {
  keepups: { kind: "keepups", counter: "keepups", unit: "count", better: "higher", windowS: null },
  wall_passes_30s: {
    kind: "wall_passes_30s",
    counter: "wall_passes",
    unit: "count",
    better: "higher",
    windowS: 30,
  },
  cone_dribble: {
    kind: "cone_dribble",
    counter: "course_time",
    unit: "s",
    better: "lower",
    windowS: null,
  },
  bounces_30s: {
    kind: "bounces_30s",
    counter: "bounces",
    unit: "count",
    better: "higher",
    windowS: 30,
  },
};

/**
 * The challenges each sport offers. Sports without a ball skill the counters understand
 * (swimming, karate, gymnastics, athletics) offer none, so the coach sees an empty catalogue
 * rather than a challenge that cannot be scored.
 */
const SPORT_SKILLS: Readonly<Partial<Record<SportKey, readonly SkillChallengeKind[]>>> = {
  football: ["keepups", "wall_passes_30s", "cone_dribble"],
  basketball: ["bounces_30s", "wall_passes_30s", "cone_dribble"],
  handball: ["wall_passes_30s", "bounces_30s", "cone_dribble"],
  volleyball: ["keepups", "wall_passes_30s"],
  tennis: ["keepups"],
  padel: ["keepups"],
  generic: ["wall_passes_30s", "cone_dribble"],
};

/** The challenge kinds offered for a sport (unknown sports resolve through `sport()`). */
export function skillChallengesFor(sportKey: string | null | undefined): SkillChallengeDef[] {
  return (SPORT_SKILLS[sport(sportKey).key] ?? []).map((k) => SKILL_CHALLENGES[k]);
}

/**
 * The label key suffix for a kind in a sport: football calls keep-ups "juggling", basketball's
 * bounces are "dribbles". Apps read `*.skills.kind.<suffix>`.
 */
const LABEL_VARIANTS: Readonly<
  Partial<Record<SportKey, Partial<Record<SkillChallengeKind, string>>>>
> = {
  football: { keepups: "keepups_football" },
  basketball: { bounces_30s: "bounces_30s_basketball" },
};

export function skillLabelKey(
  sportKey: string | null | undefined,
  kind: SkillChallengeKind,
): string {
  return LABEL_VARIANTS[sport(sportKey).key]?.[kind] ?? kind;
}

export function isSkillChallengeKind(v: string): v is SkillChallengeKind {
  return (SKILL_CHALLENGE_KINDS as readonly string[]).includes(v);
}

// --- clips --------------------------------------------------------------------------------------

/** The longest clip the app records and the worker scores. */
export const SKILL_CLIP_MAX_SECONDS = 60;
/** The largest clip accepted (a minute at 1080p is well under this). */
export const SKILL_CLIP_MAX_BYTES = 200 * 1024 * 1024;
/** Raw clips are deleted this many days after scoring unless the academy sets fewer. */
export const SKILL_CLIP_RETENTION_DAYS = 30;
/** Results at or above this confidence count at once; below it a coach checks the attempt. */
export const SKILL_AUTO_ACCEPT_CONFIDENCE = 0.7;

/** An attempt's life: upload → scoring → counted (or a coach checks it) → or rejected. */
export const SKILL_ATTEMPT_STATUSES = [
  "awaiting_upload",
  "processing",
  "scored",
  "needs_review",
  "rejected",
  "failed",
] as const;
export type SkillAttemptStatus = (typeof SKILL_ATTEMPT_STATUSES)[number];

/** Only these statuses count on progress and the leaderboard. */
export const skillAttemptCounts = (status: string) => status === "scored";

// --- the worker's result ------------------------------------------------------------------------

export const SKILL_RESULT_SCHEMA_VERSION = 1 as const;

export const SKILL_EVENT_KINDS = ["touch", "bounce", "wall", "start", "finish", "drop"] as const;
export type SkillEventKind = (typeof SKILL_EVENT_KINDS)[number];

/** Why a result is uncertain; the coach sees these as words, never a frame. */
export const SKILL_RESULT_FLAGS = [
  "ball_lost",
  "no_person",
  "several_people",
  "too_long",
  "not_finished",
] as const;
export type SkillResultFlag = (typeof SKILL_RESULT_FLAGS)[number];

/**
 * What one scoring job hands back: the count or time, its confidence, the moments it counted and
 * the reasons for doubt. Never a frame, a keypoint stream, a face or an athlete id: the object is
 * `.strict()`, so a field outside this list makes the result invalid.
 */
export const SkillResultV1 = z.strictObject({
  version: z.literal(SKILL_RESULT_SCHEMA_VERSION),
  counter: z.enum(SKILL_COUNTERS),
  value: z.number().check(z.gte(0), z.lte(10_000)),
  unit: z.enum(["count", "s"]),
  confidence: z.number().check(z.gte(0), z.lte(1)),
  durationS: z.number().check(z.gte(0), z.lte(SKILL_CLIP_MAX_SECONDS + 1)),
  framesAnalysed: z.number().check(z.int(), z.gte(0)),
  events: z
    .array(
      z.strictObject({ kind: z.enum(SKILL_EVENT_KINDS), tMs: z.number().check(z.int(), z.gte(0)) }),
    )
    .check(z.maxLength(2000)),
  flags: z.array(z.enum(SKILL_RESULT_FLAGS)).check(z.maxLength(SKILL_RESULT_FLAGS.length)),
  gpuSeconds: z.number().check(z.int(), z.gte(0), z.lte(3600)),
});
export type SkillResultV1 = z.output<typeof SkillResultV1>;

export function parseSkillResult(
  raw: unknown,
): { ok: true; result: SkillResultV1 } | { ok: false; error: string } {
  const r = SkillResultV1.safeParse(raw);
  if (r.success) return { ok: true, result: r.data };
  const first = r.error.issues[0];
  return {
    ok: false,
    error: `${first?.path.join(".") || "result"}: ${first?.message ?? "invalid"}`,
  };
}

/** The result belongs to this challenge: the counter and unit match its definition. */
export function skillResultFits(def: SkillChallengeDef, r: SkillResultV1): boolean {
  return r.counter === def.counter && r.unit === def.unit;
}

/** A counted result is accepted at once when confident and free of doubt flags. */
export function skillAutoAccepted(r: SkillResultV1): boolean {
  return r.confidence >= SKILL_AUTO_ACCEPT_CONFIDENCE && r.flags.length === 0 && r.value > 0;
}

/**
 * The deterministic result the local fake runner answers before the video DPIA is signed (no
 * GPU, no frame): a plausible, confident score for the challenge's counter.
 */
export function fakeSkillResult(def: SkillChallengeDef): SkillResultV1 {
  const value = def.unit === "s" ? 18.4 : def.windowS ? 14 : 23;
  const kind: SkillEventKind =
    def.counter === "wall_passes" ? "wall" : def.counter === "bounces" ? "bounce" : "touch";
  const events =
    def.unit === "s"
      ? [
          { kind: "start" as const, tMs: 1200 },
          { kind: "finish" as const, tMs: 19600 },
        ]
      : Array.from({ length: value }, (_, i) => ({ kind, tMs: 800 + i * 1000 }));
  return {
    version: 1,
    counter: def.counter,
    value,
    unit: def.unit,
    confidence: 0.86,
    durationS: def.unit === "s" ? 22 : (def.windowS ?? 30) + 2,
    framesAnalysed: 300,
    events,
    flags: [],
    gpuSeconds: 6,
  };
}

// --- ranking and the leaderboard privacy rule ---------------------------------------------------

export interface SkillScore {
  athleteId: string;
  /** The coach's roster name (first + last) — only coaches ever see it whole. */
  firstName: string;
  lastName: string;
  value: number;
  /** When the attempt was recorded (ISO). */
  at: string;
}

export interface RankedSkillScore extends SkillScore {
  rank: number;
}

/** Each athlete's best counted result, ranked (ties share a rank: 1, 2, 2, 4). */
export function rankSkillScores(
  scores: readonly SkillScore[],
  better: SkillChallengeDef["better"],
): RankedSkillScore[] {
  const best = new Map<string, SkillScore>();
  const beats = (x: number, y: number) => (better === "higher" ? x > y : x < y);
  for (const s of scores) {
    const cur = best.get(s.athleteId);
    if (!cur || beats(s.value, cur.value) || (s.value === cur.value && s.at < cur.at))
      best.set(s.athleteId, s);
  }
  const sorted = [...best.values()].sort(
    (a, b) =>
      (better === "higher" ? b.value - a.value : a.value - b.value) || a.at.localeCompare(b.at),
  );
  const out: RankedSkillScore[] = [];
  sorted.forEach((s, i) => {
    const prev = out[i - 1];
    out.push({ ...s, rank: prev && prev.value === s.value ? prev.rank : i + 1 });
  });
  return out;
}

export type SkillBoardViewer =
  /** The team's coaches (and academy staff above the team): the whole team, full names. */
  | { kind: "coach" }
  /** A guardian (their children) or an adult athlete (themself). */
  | { kind: "family"; own: ReadonlySet<string> };

export interface SkillBoardRow {
  rank: number;
  value: number;
  at: string;
  /** Only for coaches and the viewer's own child; null for every other row a family sees. */
  athleteId: string | null;
  /** Full name for coaches; first name for the family's own child or a named, consented row. */
  name: string | null;
  own: boolean;
}

/**
 * Who sees whom on a leaderboard (the server applies it; screens show the answer):
 * - coaches: every row, with ids and full names;
 * - families: their own child's row with the first name; every other row as rank and score
 *   only — its first name appears only when the academy shows names (`showNames`) AND that
 *   child has a `leaderboard_name` consent (`named`). Never another child's id or last name.
 */
export function skillBoardFor(
  ranked: readonly RankedSkillScore[],
  viewer: SkillBoardViewer,
  opts: { showNames: boolean; named: ReadonlySet<string> },
): SkillBoardRow[] {
  return ranked.map((r) => {
    if (viewer.kind === "coach")
      return {
        rank: r.rank,
        value: r.value,
        at: r.at,
        athleteId: r.athleteId,
        name: `${r.firstName} ${r.lastName}`.trim(),
        own: false,
      };
    const own = viewer.own.has(r.athleteId);
    const named = own || (opts.showNames && opts.named.has(r.athleteId));
    return {
      rank: r.rank,
      value: r.value,
      at: r.at,
      athleteId: own ? r.athleteId : null,
      name: named ? r.firstName : null,
      own,
    };
  });
}

/** How a skill result reads: a whole count, or seconds to one decimal. */
export function skillValueDisplay(unit: SkillChallengeDef["unit"], value: number) {
  return unit === "s"
    ? { value: Math.round(value * 10) / 10, decimals: 1 }
    : { value: Math.round(value), decimals: 0 };
}
