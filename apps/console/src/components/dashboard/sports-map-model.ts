import type { AdminSportRow } from "@academorix/api";
import {
  REGISTRY_SPORTS,
  sport,
  type Capability,
  type CompetitionFormat,
  type PointsRule,
  type ResultShape,
  type ScoringType,
  type SportKey,
  type TieBreaker,
} from "@academorix/domain";

/*
 * Pure builders for the Sports map and the per-sport Rules tab. Everything is read from the
 * registry by iterating it (never a branch on a sport's name); the academy's overlay
 * (`useSportList`) only adds whether the sport is on and how many teams and players it has.
 */

/** "TIME_TRIALS" / "full_pitch" → "Time trials" / "Full pitch": a code never reads raw. */
export function words(code: string): string {
  return code
    .toLowerCase()
    .replace(/[_-]/g, " ")
    .replace(/^./, (x) => x.toUpperCase());
}

export interface SportMapRow {
  sportKey: SportKey;
  name: string;
  scoring: ScoringType;
  /** Players per side; null = it varies (individual or open sports). */
  teamSize: number | null;
  formats: readonly CompetitionFormat[];
  result: ResultShape;
  capabilities: readonly Capability[];
  /** The academy's overlay; null while it loads or when the academy has no row for the sport. */
  enabled: boolean | null;
  activeEnrollments: number | null;
  teamCount: number | null;
}

/** One row per registry sport (all ten), joined with the academy's overlay when it is there. */
export function buildSportMapRows(overlay: readonly AdminSportRow[] | undefined): SportMapRow[] {
  const byKey = new Map((overlay ?? []).map((r) => [r.sportKey, r] as const));
  return REGISTRY_SPORTS.map((key) => {
    const cfg = sport(key);
    const mine = byKey.get(key);
    return {
      sportKey: key,
      name: cfg.name,
      scoring: cfg.scoring,
      teamSize: cfg.teamSize,
      formats: cfg.competition.formats,
      result: cfg.competition.result,
      capabilities: cfg.capabilities,
      enabled: mine ? mine.enabled : null,
      activeEnrollments: mine ? mine.activeEnrollments : null,
      teamCount: mine ? mine.teamCount : null,
    };
  });
}

export interface SportRules {
  scoring: ScoringType;
  result: ResultShape;
  formats: readonly CompetitionFormat[];
  /** Win / draw / loss points; null when the sport scores per competitor, not per match. */
  points: PointsRule | null;
  /** Gala placing points, first place first; empty when the sport has none. */
  placingPoints: readonly number[];
  tieBreakers: readonly TieBreaker[];
  scorerLabel: string | null;
  decider: string | null;
  /** Distinct performance tests across the age bands. */
  batteryTests: number;
  studioMode: "field" | "sets" | "sequence";
  studioSurfaces: readonly string[];
}

/** How a sport decides results, read from its registry entry. */
export function sportRules(key: SportKey): SportRules {
  const cfg = sport(key);
  const c = cfg.competition;
  return {
    scoring: cfg.scoring,
    result: c.result,
    formats: c.formats,
    points: c.result === "score" || c.result === "sets" ? c.points : null,
    placingPoints: c.placingPoints,
    tieBreakers: c.tieBreakers,
    scorerLabel: c.scorerLabel,
    decider: c.knockoutDecider,
    batteryTests: new Set(cfg.performance.battery.flatMap((b) => b.tests)).size,
    studioMode: cfg.studio.mode,
    studioSurfaces: cfg.studio.surfaces,
  };
}
