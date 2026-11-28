/**
 * The session plan builder: warm-up → drills → game → cool-down, each block with a
 * duration and intensity. A plan can be attached to a calendar session (the Agenda owns
 * the session; the session carries an optional `sessionPlanId`). Pure rules: totals,
 * load, ordering advice, fit against the session length, reordering.
 */
import { z } from "../zod";

import type { Id, Iso } from "../ids";
import type { SportKey } from "../sports";
import { Intensity, type IntensityLevel } from "./drills";

export const PLAN_PHASES = ["warm_up", "drill", "game", "cool_down"] as const;
export type PlanPhase = (typeof PLAN_PHASES)[number];

export const PLAN_PHASE_LABEL: Readonly<Record<PlanPhase, string>> = {
  warm_up: "Warm-up",
  drill: "Drill",
  game: "Game",
  cool_down: "Cool-down",
};

export const PlanBlockSchema = z.object({
  id: z.string().check(z.minLength(1), z.maxLength(40)),
  phase: z.enum(PLAN_PHASES),
  title: z.string().check(z.trim(), z.minLength(1, "Name the block"), z.maxLength(80)),
  drillId: z.nullable(z.string()),
  durationMin: z.number().check(z.int(), z.gte(1, "At least a minute"), z.lte(180)),
  intensity: Intensity,
  notes: z.nullable(z.string().check(z.maxLength(500))),
});
export type PlanBlock = z.output<typeof PlanBlockSchema>;

export const PlanContentSchema = z.object({
  objectives: z.string().check(z.maxLength(500)),
  blocks: z.array(PlanBlockSchema).check(z.maxLength(40)),
});
export type PlanContent = z.output<typeof PlanContentSchema>;

export interface SessionPlan extends PlanContent {
  id: Id<"sessionPlan">;
  title: string;
  sportKey: SportKey;
  teamId: Id<"team"> | null;
  /** The calendar session this plan is attached to. */
  eventId: Id<"event"> | null;
  ownerUserId: Id<"user">;
  version: number;
  updatedAt: Iso;
  archivedAt: Iso | null;
}

export interface PlanTotals {
  minutes: number;
  byPhase: Readonly<Record<PlanPhase, number>>;
  /** Duration-weighted mean intensity, 1 decimal (0 for an empty plan). */
  avgIntensity: number;
  /** Σ minutes × intensity — a session-RPE-style training load. */
  load: number;
  peakIntensity: IntensityLevel | 0;
}

export function planTotals(p: Pick<PlanContent, "blocks">): PlanTotals {
  const byPhase = { warm_up: 0, drill: 0, game: 0, cool_down: 0 } as Record<PlanPhase, number>;
  let minutes = 0;
  let load = 0;
  let peak = 0;
  for (const b of p.blocks) {
    minutes += b.durationMin;
    byPhase[b.phase] += b.durationMin;
    load += b.durationMin * b.intensity;
    peak = Math.max(peak, b.intensity);
  }
  return {
    minutes,
    byPhase,
    avgIntensity: minutes ? Math.round((load / minutes) * 10) / 10 : 0,
    load,
    peakIntensity: peak as IntensityLevel | 0,
  };
}

export interface PlanAdvice {
  level: "error" | "warning";
  message: string;
  blockId?: string;
}

/**
 * Coaching-sense checks (warnings) plus hard validation (errors). `sessionMinutes` is the
 * attached session's length, when there is one.
 */
export function checkPlan(p: PlanContent, sessionMinutes: number | null = null): PlanAdvice[] {
  const out: PlanAdvice[] = [];
  const parsed = PlanContentSchema.safeParse(p);
  if (!parsed.success)
    for (const i of parsed.error.issues) {
      const idx = typeof i.path[1] === "number" ? i.path[1] : null;
      out.push({
        level: "error",
        message: i.message,
        blockId: idx !== null ? p.blocks[idx]?.id : undefined,
      });
    }
  const ids = new Set<string>();
  for (const b of p.blocks) {
    if (ids.has(b.id))
      out.push({ level: "error", message: "Two blocks share an id", blockId: b.id });
    ids.add(b.id);
  }
  if (!p.blocks.length) return out;
  const first = p.blocks[0]!;
  const last = p.blocks[p.blocks.length - 1]!;
  if (first.phase !== "warm_up") out.push({ level: "warning", message: "Start with a warm-up" });
  if (last.phase !== "cool_down")
    out.push({ level: "warning", message: "Finish with a cool-down" });
  p.blocks.forEach((b, i) => {
    if (b.phase === "warm_up" && i > 0 && p.blocks.slice(0, i).some((x) => x.phase !== "warm_up"))
      out.push({ level: "warning", message: "Warm-up after the main work", blockId: b.id });
    if (b.phase === "warm_up" && b.intensity >= 4)
      out.push({ level: "warning", message: "Warm-up intensity is high", blockId: b.id });
    if (b.phase === "cool_down" && b.intensity >= 3)
      out.push({ level: "warning", message: "Cool-down should be light", blockId: b.id });
  });
  const t = planTotals(p);
  if (sessionMinutes !== null && t.minutes > sessionMinutes)
    out.push({
      level: "warning",
      message: `Plan runs ${t.minutes - sessionMinutes} min over the session`,
    });
  return out;
}

/** Moves a block (dnd-kit sortable → arrayMove semantics). */
export function moveBlock<T>(blocks: readonly T[], from: number, to: number): T[] {
  const next = [...blocks];
  if (from < 0 || from >= next.length) return next;
  const [item] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(next.length, to)), 0, item!);
  return next;
}

/** Start offsets per block ("0:00 warm-up, 0:15 rondo…"), minutes from the start. */
export function blockStarts(blocks: readonly Pick<PlanBlock, "durationMin">[]): number[] {
  const out: number[] = [];
  let t = 0;
  for (const b of blocks) {
    out.push(t);
    t += b.durationMin;
  }
  return out;
}

/** Scales block durations to fit a session length, keeping each ≥ 1 minute. */
export function fitToSession<T extends Pick<PlanBlock, "durationMin">>(
  blocks: readonly T[],
  minutes: number,
): T[] {
  const total = blocks.reduce((s, b) => s + b.durationMin, 0);
  if (!total || minutes <= 0) return [...blocks];
  const scaled = blocks.map((b) => ({
    ...b,
    durationMin: Math.max(1, Math.round((b.durationMin * minutes) / total)),
  }));
  // Absorb rounding drift in the longest block.
  const drift = minutes - scaled.reduce((s, b) => s + b.durationMin, 0);
  if (drift !== 0 && scaled.length) {
    const i = scaled.reduce(
      (best, b, j) => (b.durationMin > scaled[best]!.durationMin ? j : best),
      0,
    );
    scaled[i] = { ...scaled[i]!, durationMin: Math.max(1, scaled[i]!.durationMin + drift) };
  }
  return scaled;
}
