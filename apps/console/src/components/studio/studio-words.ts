/**
 * Coach Studio's words for the domain's fixed scales, in the reader's language: plan phases,
 * the five intensity steps, drill categories and durations. The domain keeps English constants
 * (`PLAN_PHASE_LABEL`, `INTENSITY_LABEL`, `DRILL_CATEGORY_LABEL`) for server text; a screen always
 * says them through these.
 */
import type { DrillCategory, IntensityLevel, PlanPhase } from "@academorix/domain";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

import type { useT } from "@/components/i18n/i18n";

type Translate = ReturnType<typeof useT>;

const PHASE: Readonly<Record<PlanPhase, AcademorixMessageKey>> = {
  warm_up: "console.studio.word.phase.warmUp",
  drill: "console.studio.word.phase.drill",
  game: "console.studio.word.phase.game",
  cool_down: "console.studio.word.phase.coolDown",
};

const INTENSITY: Readonly<Record<IntensityLevel, AcademorixMessageKey>> = {
  1: "console.studio.word.intensity.recovery",
  2: "console.studio.word.intensity.light",
  3: "console.studio.word.intensity.moderate",
  4: "console.studio.word.intensity.hard",
  5: "console.studio.word.intensity.maximal",
};

const CATEGORY: Readonly<Record<DrillCategory, AcademorixMessageKey>> = {
  warm_up: "console.studio.word.category.warmUp",
  technical: "console.studio.word.category.technical",
  tactical: "console.studio.word.category.tactical",
  physical: "console.studio.word.category.physical",
  game: "console.studio.word.category.game",
  set_piece: "console.studio.word.category.setPiece",
  cool_down: "console.studio.word.category.coolDown",
};

/** "Warm-up", "Drill", "Game", "Cool-down" in the reader's language. */
export function phaseWord(t: Translate, phase: PlanPhase): string {
  return t(PHASE[phase]);
}

/** "Recovery" … "Maximal" (1–5); an out-of-range value is clamped. */
export function intensityWord(t: Translate, level: number): string {
  const i = Math.min(5, Math.max(1, Math.round(level))) as IntensityLevel;
  return t(INTENSITY[i]);
}

export function categoryWord(t: Translate, category: DrillCategory): string {
  return t(CATEGORY[category]);
}

/** Minutes → "45 min" / "1 h 05 min", in the reader's language. */
export function minutesWord(t: Translate, minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return t("console.studio.plan.minutesShort", { minutes: m });
  return t("console.studio.word.hoursMinutes", {
    hours: Math.floor(m / 60),
    minutes: String(m % 60).padStart(2, "0"),
  });
}
