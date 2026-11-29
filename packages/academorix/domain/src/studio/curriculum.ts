/**
 * A curriculum (row 2.34): the academy's ordered teaching programme for one sport, optionally
 * narrowed to a level and an age group. It is a list of units ("Week 1 — first touch"), each an
 * ordered list of drills from the drill library. A coach turns a unit into a session plan with
 * one tap (`planFromUnit`), so the curriculum and the plans share the same drills. Pure rules.
 */
import { z } from "zod";

import type { Id, Iso } from "../core/ids";
import type { SportKey } from "../sports/sports";
import type { DrillCategory, IntensityLevel } from "./drills";
import type { PlanBlock, PlanContent, PlanPhase } from "./session-plan";

export const CURRICULUM_STATUSES = ["draft", "published"] as const;
export type CurriculumStatus = (typeof CURRICULUM_STATUSES)[number];
export const CURRICULUM_STATUS_LABEL: Readonly<Record<CurriculumStatus, string>> = {
  draft: "Draft",
  published: "Published",
};

export const CURRICULUM_MAX_UNITS = 60;
export const CURRICULUM_MAX_UNIT_DRILLS = 20;

export const CurriculumDrillSchema = z.object({
  drillId: z.string().min(1).max(60),
  /** Overrides the drill's own duration in this unit. */
  durationMin: z.number().int().min(1, "At least a minute").max(180).nullable(),
  notes: z.string().max(300).nullable(),
});
export type CurriculumDrill = z.infer<typeof CurriculumDrillSchema>;

export const CurriculumUnitSchema = z.object({
  id: z.string().min(1).max(40),
  title: z.string().trim().min(1, "Name the unit").max(80),
  focus: z.string().trim().max(300),
  drills: z.array(CurriculumDrillSchema).max(CURRICULUM_MAX_UNIT_DRILLS),
});
export type CurriculumUnit = z.infer<typeof CurriculumUnitSchema>;

export const CurriculumContentSchema = z.object({
  summary: z.string().trim().max(500),
  units: z.array(CurriculumUnitSchema).max(CURRICULUM_MAX_UNITS),
});
export type CurriculumContent = z.infer<typeof CurriculumContentSchema>;

export const CurriculumDraftSchema = z.object({
  title: z.string().trim().min(2, "Name the curriculum").max(80),
  /** "" = every level. */
  level: z.string().trim().max(40),
  /** "" = every age group. */
  ageGroup: z.string().trim().max(12),
  status: z.enum(CURRICULUM_STATUSES),
  content: CurriculumContentSchema,
});
export type CurriculumDraft = z.infer<typeof CurriculumDraftSchema>;

export interface Curriculum extends CurriculumDraft {
  id: Id<"curriculum">;
  sportKey: SportKey;
  version: number;
  updatedAt: Iso;
  archivedAt: Iso | null;
}

/** Field errors of a draft beyond the schema: unit ids are unique, a published one has units. */
export function checkCurriculum(d: CurriculumDraft): string | null {
  const parsed = CurriculumDraftSchema.safeParse(d);
  if (!parsed.success) return parsed.error.issues[0]?.message ?? "The curriculum isn't valid";
  const ids = new Set<string>();
  for (const u of d.content.units) {
    if (ids.has(u.id)) return "Two units share an id";
    ids.add(u.id);
  }
  if (d.status === "published" && d.content.units.length === 0)
    return "Add at least one unit before publishing";
  if (d.status === "published" && d.content.units.some((u) => u.drills.length === 0))
    return "Every unit needs at least one drill before publishing";
  return null;
}

/** Whether a curriculum is meant for a team: an empty level / age group matches every team. */
export function curriculumFits(
  c: Pick<Curriculum, "sportKey" | "level" | "ageGroup">,
  team: { sportKey: string; level?: string | null; ageGroup?: string | null },
): boolean {
  if (c.sportKey !== team.sportKey) return false;
  const same = (want: string, have: string | null | undefined) =>
    !want || want.toLowerCase() === (have ?? "").trim().toLowerCase();
  return same(c.level, team.level) && same(c.ageGroup, team.ageGroup);
}

/** The plan phase a drill of this category belongs in. */
export function phaseOfCategory(category: DrillCategory): PlanPhase {
  if (category === "warm_up") return "warm_up";
  if (category === "cool_down") return "cool_down";
  if (category === "game") return "game";
  return "drill";
}

/** What the curriculum needs to know about a library drill to plan with it. */
export interface CurriculumDrillInfo {
  id: string;
  title: string;
  category: DrillCategory;
  durationMin: number;
  intensity: IntensityLevel;
}

export interface UnitTotals {
  drills: number;
  minutes: number;
}

export function unitTotals(
  unit: Pick<CurriculumUnit, "drills">,
  drills: ReadonlyMap<string, Pick<CurriculumDrillInfo, "durationMin">>,
): UnitTotals {
  let minutes = 0;
  for (const d of unit.drills) minutes += d.durationMin ?? drills.get(d.drillId)?.durationMin ?? 0;
  return { drills: unit.drills.length, minutes };
}

/**
 * The session plan content of a unit: one block per drill, in the unit's order, each in the
 * phase its category belongs to. A drill that is no longer in the library is left out.
 */
export function planFromUnit(
  unit: CurriculumUnit,
  drills: ReadonlyMap<string, CurriculumDrillInfo>,
): PlanContent {
  const blocks: PlanBlock[] = [];
  unit.drills.forEach((d, i) => {
    const info = drills.get(d.drillId);
    if (!info) return;
    blocks.push({
      id: `${unit.id}-${i + 1}`.slice(0, 40),
      phase: phaseOfCategory(info.category),
      title: info.title.slice(0, 80),
      drillId: info.id,
      durationMin: d.durationMin ?? info.durationMin,
      intensity: info.intensity,
      notes: d.notes,
    });
  });
  return { objectives: unit.focus.slice(0, 500), blocks };
}
