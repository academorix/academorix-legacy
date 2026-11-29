/**
 * Swimming doesn't use a field: a swim session is a set builder. A set is written the
 * way coaches write it on the whiteboard — "8×50 free on 1:00 EN2" — and totals roll up
 * per zone. Pure: parsing, formatting and totals, no clock.
 */
import { z } from "../core/zod";

export const STROKES = [
  "free",
  "back",
  "breast",
  "fly",
  "im",
  "choice",
  "kick",
  "pull",
  "drill",
] as const;
export type Stroke = (typeof STROKES)[number];

/** Training zones (UK/US convention), easiest → hardest. */
export const SWIM_ZONES = ["REC", "EN1", "EN2", "EN3", "SP1", "SP2", "SP3"] as const;
export type SwimZone = (typeof SWIM_ZONES)[number];

export const SWIM_ZONE_LABEL: Readonly<Record<SwimZone, string>> = {
  REC: "Recovery",
  EN1: "Aerobic",
  EN2: "Threshold",
  EN3: "VO₂ max",
  SP1: "Lactate tolerance",
  SP2: "Lactate production",
  SP3: "Sprint",
};

export const SWIM_EQUIPMENT = ["fins", "paddles", "pull_buoy", "kickboard", "snorkel"] as const;

export const SwimSetSchema = z.object({
  id: z.string().check(z.minLength(1)),
  reps: z.number().check(z.int(), z.gte(1), z.lte(100)),
  distance: z.number().check(z.int(), z.gte(25), z.lte(3000)),
  stroke: z.enum(STROKES),
  /** Send-off ("on 1:00"), seconds. */
  intervalSec: z.nullable(z.number().check(z.int(), z.gte(10), z.lte(1800))),
  /** Fixed rest instead of a send-off, seconds. */
  restSec: z.nullable(z.number().check(z.int(), z.gte(0), z.lte(600))),
  zone: z.enum(SWIM_ZONES),
  /** Target pace, seconds per 100 m. */
  paceSecPer100: z.nullable(z.number().check(z.gte(40), z.lte(300))),
  equipment: z.array(z.enum(SWIM_EQUIPMENT)).check(z.maxLength(5)),
  note: z.nullable(z.string().check(z.maxLength(200))),
});
export type SwimSet = z.output<typeof SwimSetSchema>;

export const SwimBlockSchema = z.object({
  id: z.string().check(z.minLength(1)),
  title: z.string().check(z.minLength(1), z.maxLength(60)),
  rounds: z.number().check(z.int(), z.gte(1), z.lte(20)),
  sets: z.array(SwimSetSchema).check(z.maxLength(40)),
});
export type SwimBlock = z.output<typeof SwimBlockSchema>;

export const SwimPlanSchema = z.object({
  poolLength: z.union([z.literal(25), z.literal(50)]),
  blocks: z.array(SwimBlockSchema).check(z.maxLength(20)),
  /** Lane groups, fastest first; athletes are placed into a lane. */
  lanes: z
    .array(
      z.object({
        id: z.string().check(z.minLength(1)),
        name: z.string().check(z.minLength(1), z.maxLength(30)),
        /** Added to every send-off for this lane, seconds (slower lanes get more). */
        intervalOffsetSec: z.number().check(z.int(), z.gte(-60), z.lte(120)),
        athleteIds: z.array(z.string()).check(z.maxLength(12)),
      }),
    )
    .check(z.maxLength(10)),
});
export type SwimPlan = z.output<typeof SwimPlanSchema>;

const STROKE_ALIASES: Readonly<Record<string, Stroke>> = {
  free: "free",
  freestyle: "free",
  fr: "free",
  back: "back",
  backstroke: "back",
  bk: "back",
  breast: "breast",
  breaststroke: "breast",
  br: "breast",
  fly: "fly",
  butterfly: "fly",
  im: "im",
  choice: "choice",
  ch: "choice",
  kick: "kick",
  pull: "pull",
  drill: "drill",
};

/** "1:00" → 60, "45" → 45, ":45" → 45. Null when it isn't a time. */
export function parseSendOff(text: string): number | null {
  const t = text.trim();
  const clock = /^(\d{0,2}):(\d{2})$/.exec(t);
  if (clock) {
    const sec = Number(clock[2]);
    return sec >= 60 ? null : Number(clock[1] || 0) * 60 + sec;
  }
  return /^\d{1,4}$/.test(t) ? Number(t) : null;
}

/** 75 → "1:15". */
export function formatSendOff(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * Parses whiteboard notation: `8x50 free on 1:00 EN2`, `4 × 100 IM @1:45`,
 * `6x25 fly r15 SP3`. Returns null when the reps × distance head is missing.
 */
export function parseSwimSet(text: string, id = "set"): SwimSet | null {
  const t = text.trim().toLowerCase().replace(/×/g, "x");
  const head = /^(\d{1,3})\s*x\s*(\d{2,4})\b/.exec(t);
  if (!head) return null;
  const rest = t.slice(head[0].length);
  const words = rest.split(/\s+/).filter(Boolean);
  let stroke: Stroke = "free";
  let intervalSec: number | null = null;
  let restSec: number | null = null;
  let zone: SwimZone = "EN1";
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    if (STROKE_ALIASES[w]) stroke = STROKE_ALIASES[w];
    else if ((w === "on" || w === "@") && words[i + 1]) intervalSec = parseSendOff(words[++i]!);
    else if (w.startsWith("@")) intervalSec = parseSendOff(w.slice(1));
    else if (/^r\d+$/.test(w)) restSec = Number(w.slice(1));
    else if ((SWIM_ZONES as readonly string[]).includes(w.toUpperCase()))
      zone = w.toUpperCase() as SwimZone;
  }
  const parsed = SwimSetSchema.safeParse({
    id,
    reps: Number(head[1]),
    distance: Number(head[2]),
    stroke,
    intervalSec,
    restSec,
    zone,
    paceSecPer100: null,
    equipment: [],
    note: null,
  });
  return parsed.success ? parsed.data : null;
}

const STROKE_LABEL: Readonly<Record<Stroke, string>> = {
  free: "free",
  back: "back",
  breast: "breast",
  fly: "fly",
  im: "IM",
  choice: "choice",
  kick: "kick",
  pull: "pull",
  drill: "drill",
};

/** "8×50 free on 1:00 · EN2". */
export function formatSwimSet(s: SwimSet, intervalOffsetSec = 0): string {
  const timing =
    s.intervalSec !== null
      ? ` on ${formatSendOff(s.intervalSec + intervalOffsetSec)}`
      : s.restSec !== null
        ? ` r${s.restSec}`
        : "";
  return `${s.reps}×${s.distance} ${STROKE_LABEL[s.stroke]}${timing} · ${s.zone}`;
}

/** Seconds one set takes: reps × send-off, else swim time from pace + rest. */
export function swimSetSeconds(s: SwimSet, intervalOffsetSec = 0): number {
  if (s.intervalSec !== null) return s.reps * (s.intervalSec + intervalOffsetSec);
  const pace = s.paceSecPer100 ?? 105;
  return s.reps * ((s.distance / 100) * pace + (s.restSec ?? 15));
}

export interface SwimTotals {
  distance: number;
  seconds: number;
  byZone: Readonly<Record<SwimZone, number>>;
}

export function swimTotals(plan: Pick<SwimPlan, "blocks">, intervalOffsetSec = 0): SwimTotals {
  const byZone = Object.fromEntries(SWIM_ZONES.map((zone) => [zone, 0])) as Record<
    SwimZone,
    number
  >;
  let distance = 0;
  let seconds = 0;
  for (const b of plan.blocks)
    for (const s of b.sets) {
      const d = b.rounds * s.reps * s.distance;
      distance += d;
      byZone[s.zone] += d;
      seconds += b.rounds * swimSetSeconds(s, intervalOffsetSec);
    }
  return { distance, seconds: Math.round(seconds), byZone };
}

/** Lengths of the pool one set covers (a 50 in a 25 m pool is 2 lengths). */
export const lengthsOf = (s: SwimSet, poolLength: 25 | 50) => (s.reps * s.distance) / poolLength;
