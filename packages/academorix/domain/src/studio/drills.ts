/**
 * Drills and the drill library. A drill is reusable coaching content: objective, time,
 * intensity, player numbers, equipment, coaching points and (optionally) a diagram board.
 * The library merges three sources — the coach's own, the academy's shared drills, and
 * built-in templates — and filters them without knowing any sport by name.
 */
import { z } from "../core/zod";

import type { Id, Iso } from "../core/ids";
import type { SportKey } from "../sports/sports";

export const DRILL_CATEGORIES = [
  "warm_up",
  "technical",
  "tactical",
  "physical",
  "game",
  "set_piece",
  "cool_down",
] as const;
export type DrillCategory = (typeof DRILL_CATEGORIES)[number];

export const DRILL_CATEGORY_LABEL: Readonly<Record<DrillCategory, string>> = {
  warm_up: "Warm-up",
  technical: "Technical",
  tactical: "Tactical",
  physical: "Physical",
  game: "Game",
  set_piece: "Set piece",
  cool_down: "Cool-down",
};

export const DRILL_SOURCES = ["own", "academy", "template"] as const;
export type DrillSource = (typeof DRILL_SOURCES)[number];

/** Intensity on a 1–5 scale (1 = recovery, 5 = maximal). */
export const Intensity = z.number().check(z.int(), z.gte(1), z.lte(5));
export type IntensityLevel = 1 | 2 | 3 | 4 | 5;

export const INTENSITY_LABEL: Readonly<Record<IntensityLevel, string>> = {
  1: "Recovery",
  2: "Light",
  3: "Moderate",
  4: "Hard",
  5: "Maximal",
};

export const DrillDraftSchema = z
  .object({
    title: z.string().check(z.trim(), z.minLength(2, "Give the drill a title"), z.maxLength(80)),
    category: z.enum(DRILL_CATEGORIES),
    objective: z.string().check(z.trim(), z.maxLength(300)),
    durationMin: z.number().check(z.int(), z.gte(1, "At least a minute"), z.lte(120)),
    intensity: Intensity,
    minPlayers: z.number().check(z.int(), z.gte(1), z.lte(60)),
    maxPlayers: z.nullable(z.number().check(z.int(), z.gte(1), z.lte(60))),
    equipment: z.array(z.string().check(z.minLength(1), z.maxLength(40))).check(z.maxLength(20)),
    coachingPoints: z
      .array(z.string().check(z.trim(), z.minLength(1), z.maxLength(160)))
      .check(z.maxLength(12)),
    tags: z
      .array(z.string().check(z.trim(), z.minLength(1), z.maxLength(30)))
      .check(z.maxLength(12)),
    ageGroups: z.array(z.string().check(z.maxLength(12))).check(z.maxLength(12)),
  })
  .check(
    z.refine((d) => d.maxPlayers === null || d.maxPlayers >= d.minPlayers, {
      message: "Max players must be at least the minimum",
      path: ["maxPlayers"],
    }),
  );
export type DrillDraft = z.output<typeof DrillDraftSchema>;

export interface Drill extends DrillDraft {
  id: Id<"drill">;
  sportKey: SportKey;
  source: DrillSource;
  /** Owner for `own` drills; null for academy / template drills. */
  ownerUserId: Id<"user"> | null;
  /** The diagram, if drawn. */
  boardId: Id<"board"> | null;
  version: number;
  updatedAt: Iso;
  archivedAt: Iso | null;
}

export interface DrillQuery {
  q?: string;
  sportKey?: SportKey;
  category?: DrillCategory;
  source?: DrillSource;
  /** Only drills that fit in this many minutes. */
  maxDurationMin?: number;
  /** Only drills that work with this many players. */
  players?: number;
}

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");

/** Filters and orders a library: own → academy → template, then title. */
export function filterDrills<D extends Drill>(drills: readonly D[], q: DrillQuery = {}): D[] {
  const needle = q.q ? norm(q.q.trim()) : "";
  const rank: Record<DrillSource, number> = { own: 0, academy: 1, template: 2 };
  return drills
    .filter((d) => !d.archivedAt)
    .filter((d) => !q.sportKey || d.sportKey === q.sportKey)
    .filter((d) => !q.category || d.category === q.category)
    .filter((d) => !q.source || d.source === q.source)
    .filter((d) => q.maxDurationMin === undefined || d.durationMin <= q.maxDurationMin)
    .filter(
      (d) =>
        q.players === undefined ||
        (d.minPlayers <= q.players && (d.maxPlayers === null || d.maxPlayers >= q.players)),
    )
    .filter(
      (d) =>
        !needle ||
        norm(
          [d.title, d.objective, ...d.tags, ...d.coachingPoints, ...d.equipment].join(" "),
        ).includes(needle),
    )
    .sort((a, b) => rank[a.source] - rank[b.source] || a.title.localeCompare(b.title));
}

/** Validates a draft, returning field → message for the form. */
export function validateDrillDraft(
  input: unknown,
): { ok: true; draft: DrillDraft } | { ok: false; errors: Record<string, string> } {
  const res = DrillDraftSchema.safeParse(input);
  if (res.success) return { ok: true, draft: res.data };
  const errors: Record<string, string> = {};
  for (const i of res.error.issues) {
    const k = i.path.join(".") || "form";
    errors[k] ??= i.message;
  }
  return { ok: false, errors };
}

/** Copying a template or academy drill makes an editable `own` drill. */
export function forkDrill<D extends Drill>(
  d: D,
  id: Id<"drill">,
  ownerUserId: Id<"user">,
  now: Iso,
): Drill {
  return {
    ...d,
    id,
    title: d.source === "own" ? `${d.title} (copy)` : d.title,
    source: "own",
    ownerUserId,
    boardId: null,
    version: 1,
    updatedAt: now,
    archivedAt: null,
  };
}
