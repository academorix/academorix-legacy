/**
 * The Sport Registry — the behaviour layer of the sport-agnostic strategy.
 * Terminology, capabilities, scoring and tactical config are versioned code,
 * identical for every tenant. A tenant enables a subset (the overlay) and may
 * relabel terms, but never changes behaviour. Never branch on a sport's name:
 * ask the registry.
 */

import { CARD_CONFIGS, CARD_TIER_THRESHOLDS, type SportCardConfig } from "../cards/card-config";
import { SPORT_ILLUSTRATIONS, type SportIllustration } from "./sport-illustrations";
import { STUDIO_CONFIG } from "../studio/config";
import type { StudioConfig } from "../studio/config";
import { COMPETITION_CONFIG, type CompetitionConfig } from "../competition/config";
import { PERFORMANCE_CONFIG, type PerformanceConfig } from "../development/performance-tests";
import type { SportVideoConfig, SportVideoMatchData } from "../video/sport-video";

export type SportKey =
  | "football"
  | "swimming"
  | "tennis"
  | "basketball"
  | "karate"
  | "volleyball"
  | "handball"
  | "padel"
  | "athletics"
  | "gymnastics"
  | "generic";

export type Capability =
  | "FORMATIONS"
  | "LINEUP_BUILDER"
  | "LEAGUE_TABLE"
  | "BRACKET_TOURNAMENT"
  | "DRILL_LIBRARY"
  | "BELT_PROGRESSION"
  | "TIME_TRIALS"
  /** Coach Studio field board — the sport's studio mode is `field` with at least one surface. */
  | "TACTICAL_BOARD"
  /** Track & field: marks recorded as times (track) or metres (jumps, throws). */
  | "ATHLETICS_TRACK";

/**
 * How a sport decides results — each value has one strategy in `competition/scoring.ts`.
 * DISTANCE / HEIGHT / APPARATUS are individual (athletics field events, gymnastics).
 */
export type ScoringType =
  | "GOALS"
  | "POINTS"
  | "SETS"
  | "TIME"
  | "BELT"
  | "DISTANCE"
  | "HEIGHT"
  | "APPARATUS";

/** The words a screen uses for this sport. Every key is required — the registry self-validates. */
export interface Terminology {
  event: string;
  events: string;
  training: string;
  venue: string;
  score: string;
  mvp: string;
  squad: string;
  position: string;
}

export type AttributeType = "rating" | "number" | "duration" | "select" | "boolean";

/** One typed field in an attribute set — defined in code, never at runtime. */
export interface AttributeDef {
  key: string;
  label: string;
  type: AttributeType;
  group: string;
  /** Development taxonomy bucket; defaults to technical (see `development/skills`). */
  skillCategory?: "technical" | "tactical" | "physical" | "mental";
  min?: number;
  max?: number;
  unit?: string;
  options?: readonly string[];
  /** Lower is better (e.g. a swim time). */
  lowerIsBetter?: boolean;
}

/** A versioned set of attributes; historic records keep the version they were recorded under. */
export interface AttributeSet {
  version: number;
  card: "rating_card" | "time_trial" | "belt" | "level";
  attributes: readonly AttributeDef[];
}

export interface SportConfig {
  key: SportKey;
  name: string;
  /** SF Symbol / Material icon hints for native UIs. */
  icon: { sf: string; md: string };
  teamSize: number | null;
  scoring: ScoringType;
  requiresOpponent: boolean;
  capabilities: readonly Capability[];
  terminology: Terminology;
  attributeSet: AttributeSet;
  /** How the player card lays out this sport: `{ layout, stats, tiers }` (see card-config.ts). */
  card: SportCardConfig;
  /** Coach Studio: board mode, surfaces, set pieces, equipment (see studio/config.ts). */
  studio: StudioConfig;
  /** Development: the performance-test battery per age (see development/performance-tests.ts). */
  performance: PerformanceConfig;
  /** Competition: formats, result shape, points rule, tie-breakers (see competition/config.ts). */
  competition: CompetitionConfig;
  /** The brand illustrations for the sport and where it is played (see sport-illustrations.ts). */
  illustration: SportIllustration;
  /**
   * Video analysis: pitch, speed thresholds, involvement radius, heat map grid, calibration
   * landmarks (see video/sport-video.ts). Absent: the generic field defaults (`sportVideo`).
   */
  video?: SportVideoConfig;
  /**
   * Video analysis match data (ACA-2829): periods, set pieces, pressing and tag suggestions (see
   * video/sport-video.ts). Absent: two periods as a hint and no set-piece or pressing rule.
   */
  videoMatchData?: SportVideoMatchData;
}

const rating = (key: string, label: string, group: string): AttributeDef => ({
  key,
  label,
  type: "rating",
  group,
  min: 1,
  max: 99,
});

export const SPORTS: Readonly<Record<SportKey, SportConfig>> = {
  football: {
    key: "football",
    name: "Football",
    icon: { sf: "soccerball", md: "sports_soccer" },
    teamSize: 11,
    scoring: "GOALS",
    requiresOpponent: true,
    capabilities: [
      "FORMATIONS",
      "TACTICAL_BOARD",
      "LINEUP_BUILDER",
      "LEAGUE_TABLE",
      "BRACKET_TOURNAMENT",
      "DRILL_LIBRARY",
    ],
    terminology: {
      event: "Match",
      events: "Matches",
      training: "Training",
      venue: "Pitch",
      score: "Goals",
      mvp: "Player of the match",
      squad: "Squad",
      position: "Position",
    },
    attributeSet: {
      version: 1,
      card: "rating_card",
      attributes: [
        { ...rating("pac", "Pace", "Primary"), skillCategory: "physical" },
        rating("sho", "Shooting", "Primary"),
        rating("pas", "Passing", "Primary"),
        rating("dri", "Dribbling", "Primary"),
        { ...rating("def", "Defending", "Primary"), skillCategory: "tactical" },
        { ...rating("phy", "Physical", "Primary"), skillCategory: "physical" },
        {
          key: "position",
          label: "Position",
          type: "select",
          group: "Position",
          options: ["GK", "DEF", "MID", "FWD"],
        },
        {
          key: "foot",
          label: "Preferred foot",
          type: "select",
          group: "Position",
          options: ["Left", "Right", "Both"],
        },
      ],
    },
    card: CARD_CONFIGS.football,
    studio: STUDIO_CONFIG.football,
    performance: PERFORMANCE_CONFIG.football,
    competition: COMPETITION_CONFIG.football,
    illustration: SPORT_ILLUSTRATIONS.football,
    video: {
      pitch: { lengthM: 105, widthM: 68 },
      // High-speed running from 19.8 km/h, sprints from 25.2 km/h for at least a second (the
      // usual adult bands; the wearables suggester's PAC scale starts at 5.5 m/s too).
      highSpeedMps: 5.5,
      sprintMps: 7.0,
      sprintMinS: 1.0,
      involvementRadiusM: 1.5,
      heatmap: { cols: 12, rows: 8 },
      landmarks: [
        { key: "penalty_spot_left", fx: 0, fy: 0.5, dxM: 11, dyM: 0 },
        { key: "penalty_spot_right", fx: 1, fy: 0.5, dxM: 11, dyM: 0, fromRight: true },
        { key: "box_left_far", fx: 0, fy: 0, dxM: 16.5, dyM: -20.16 },
        { key: "box_left_near", fx: 0, fy: 1, dxM: 16.5, dyM: 20.16 },
        { key: "box_right_far", fx: 1, fy: 0, dxM: 16.5, dyM: -20.16, fromRight: true },
        { key: "box_right_near", fx: 1, fy: 1, dxM: 16.5, dyM: 20.16, fromRight: true },
      ],
    },
    videoMatchData: {
      periods: { count: 2, minutes: 45 },
      setPieces: ["corner", "free_kick", "throw_in", "penalty", "goal_kick", "kick_off"],
      // The laws of the game: penalty mark 11 m, goal area 5.5 m deep and 18.32 m wide.
      setPieceGeometry: { penaltyMarkM: 11, goalAreaDepthM: 5.5, goalAreaHalfWidthM: 9.16 },
      // Closing down: two or more opponents within 5 m of the ball carrier for 1.5 s.
      press: { radiusM: 5, minS: 1.5, minPressers: 2 },
      tagPresets: [
        { key: "chance_created", colour: "success" },
        { key: "build_up", colour: "accent" },
        { key: "pressing_trigger", colour: "accent" },
        { key: "transition", colour: "accent" },
        { key: "set_piece_routine", colour: "default" },
        { key: "defensive_error", colour: "danger" },
        { key: "good_play", colour: "success" },
        { key: "to_work_on", colour: "warning" },
      ],
    },
  },
  swimming: {
    key: "swimming",
    name: "Swimming",
    icon: { sf: "figure.pool.swim", md: "pool" },
    teamSize: null,
    scoring: "TIME",
    requiresOpponent: false,
    capabilities: ["TIME_TRIALS", "LEAGUE_TABLE", "DRILL_LIBRARY"],
    terminology: {
      event: "Meet",
      events: "Meets",
      training: "Swim session",
      venue: "Pool",
      score: "Time",
      mvp: "Swimmer of the meet",
      squad: "Squad",
      position: "Stroke",
    },
    attributeSet: {
      version: 1,
      card: "time_trial",
      attributes: [
        {
          key: "free50",
          label: "50m Freestyle",
          type: "duration",
          group: "Personal bests",
          unit: "s",
          lowerIsBetter: true,
        },
        {
          key: "back50",
          label: "50m Backstroke",
          type: "duration",
          group: "Personal bests",
          unit: "s",
          lowerIsBetter: true,
        },
        {
          key: "breast50",
          label: "50m Breaststroke",
          type: "duration",
          group: "Personal bests",
          unit: "s",
          lowerIsBetter: true,
        },
        {
          key: "fly50",
          label: "50m Butterfly",
          type: "duration",
          group: "Personal bests",
          unit: "s",
          lowerIsBetter: true,
        },
        {
          key: "stroke",
          label: "Main stroke",
          type: "select",
          group: "Profile",
          options: ["Freestyle", "Backstroke", "Breaststroke", "Butterfly", "IM"],
        },
      ],
    },
    card: CARD_CONFIGS.swimming,
    studio: STUDIO_CONFIG.swimming,
    performance: PERFORMANCE_CONFIG.swimming,
    competition: COMPETITION_CONFIG.swimming,
    illustration: SPORT_ILLUSTRATIONS.swimming,
  },
  tennis: {
    key: "tennis",
    name: "Tennis",
    icon: { sf: "tennisball", md: "sports_tennis" },
    teamSize: null,
    scoring: "SETS",
    requiresOpponent: true,
    capabilities: ["TACTICAL_BOARD", "BRACKET_TOURNAMENT", "DRILL_LIBRARY"],
    terminology: {
      event: "Match",
      events: "Matches",
      training: "Practice",
      venue: "Court",
      score: "Sets",
      mvp: "Player of the day",
      squad: "Group",
      position: "Play style",
    },
    attributeSet: {
      version: 1,
      card: "rating_card",
      attributes: [
        rating("serve", "Serve", "Strokes"),
        rating("forehand", "Forehand", "Strokes"),
        rating("backhand", "Backhand", "Strokes"),
        rating("volley", "Volley", "Strokes"),
        rating("movement", "Movement", "Physical"),
        {
          key: "hand",
          label: "Plays",
          type: "select",
          group: "Profile",
          options: ["Right-handed", "Left-handed"],
        },
      ],
    },
    card: CARD_CONFIGS.tennis,
    studio: STUDIO_CONFIG.tennis,
    performance: PERFORMANCE_CONFIG.tennis,
    competition: COMPETITION_CONFIG.tennis,
    illustration: SPORT_ILLUSTRATIONS.tennis,
  },
  basketball: {
    key: "basketball",
    name: "Basketball",
    icon: { sf: "basketball", md: "sports_basketball" },
    teamSize: 5,
    scoring: "POINTS",
    requiresOpponent: true,
    capabilities: [
      "TACTICAL_BOARD",
      "LINEUP_BUILDER",
      "LEAGUE_TABLE",
      "BRACKET_TOURNAMENT",
      "DRILL_LIBRARY",
    ],
    terminology: {
      event: "Game",
      events: "Games",
      training: "Practice",
      venue: "Court",
      score: "Points",
      mvp: "MVP",
      squad: "Roster",
      position: "Position",
    },
    attributeSet: {
      version: 1,
      card: "rating_card",
      attributes: [
        rating("shooting", "Shooting", "Primary"),
        rating("handling", "Ball handling", "Primary"),
        rating("passing", "Passing", "Primary"),
        rating("defense", "Defense", "Primary"),
        rating("rebounding", "Rebounding", "Primary"),
        {
          key: "position",
          label: "Position",
          type: "select",
          group: "Position",
          options: ["PG", "SG", "SF", "PF", "C"],
        },
      ],
    },
    card: CARD_CONFIGS.basketball,
    studio: STUDIO_CONFIG.basketball,
    performance: PERFORMANCE_CONFIG.basketball,
    competition: COMPETITION_CONFIG.basketball,
    illustration: SPORT_ILLUSTRATIONS.basketball,
    // Four quarters; no set-piece or pressing rule yet (the pipeline's rules are for a field with
    // goal lines), so the boards show "needs the pipeline" for those.
    videoMatchData: {
      periods: { count: 4, minutes: 10 },
      setPieces: [],
      tagPresets: [
        { key: "good_play", colour: "success" },
        { key: "to_work_on", colour: "warning" },
        { key: "key_moment", colour: "accent" },
      ],
    },
  },
  karate: {
    key: "karate",
    name: "Karate",
    icon: { sf: "figure.martial.arts", md: "sports_martial_arts" },
    teamSize: null,
    scoring: "BELT",
    requiresOpponent: false,
    capabilities: ["BELT_PROGRESSION", "DRILL_LIBRARY"],
    terminology: {
      event: "Grading",
      events: "Gradings",
      training: "Class",
      venue: "Dojo",
      score: "Grade",
      mvp: "Student of the month",
      squad: "Class",
      position: "Style",
    },
    attributeSet: {
      version: 2,
      card: "belt",
      attributes: [
        {
          key: "belt",
          label: "Belt",
          type: "select",
          group: "Grade",
          options: ["White", "Yellow", "Orange", "Green", "Blue", "Purple", "Brown", "Black"],
        },
        {
          key: "stripes",
          label: "Stripes",
          type: "number",
          group: "Grade",
          min: 0,
          max: 3,
        },
        rating("kihon", "Kihon", "Technique"),
        rating("kata", "Kata", "Technique"),
        rating("kumite", "Kumite", "Technique"),
      ],
    },
    card: CARD_CONFIGS.karate,
    studio: STUDIO_CONFIG.karate,
    performance: PERFORMANCE_CONFIG.karate,
    competition: COMPETITION_CONFIG.karate,
    illustration: SPORT_ILLUSTRATIONS.karate,
  },
  volleyball: {
    key: "volleyball",
    name: "Volleyball",
    icon: { sf: "volleyball", md: "sports_volleyball" },
    teamSize: 6,
    scoring: "SETS",
    requiresOpponent: true,
    capabilities: [
      "TACTICAL_BOARD",
      "LINEUP_BUILDER",
      "LEAGUE_TABLE",
      "BRACKET_TOURNAMENT",
      "DRILL_LIBRARY",
    ],
    terminology: {
      event: "Match",
      events: "Matches",
      training: "Training",
      venue: "Court",
      score: "Sets",
      mvp: "MVP",
      squad: "Squad",
      position: "Position",
    },
    attributeSet: {
      version: 1,
      card: "rating_card",
      attributes: [
        rating("serve", "Serve", "Skills"),
        rating("reception", "Reception", "Skills"),
        rating("setting", "Setting", "Skills"),
        rating("attack", "Attack", "Skills"),
        rating("block", "Block", "Skills"),
        { ...rating("defense", "Defense", "Skills"), skillCategory: "tactical" },
        {
          key: "position",
          label: "Position",
          type: "select",
          group: "Position",
          options: ["Setter", "Outside hitter", "Opposite", "Middle blocker", "Libero"],
        },
      ],
    },
    card: CARD_CONFIGS.volleyball,
    studio: STUDIO_CONFIG.volleyball,
    performance: PERFORMANCE_CONFIG.volleyball,
    competition: COMPETITION_CONFIG.volleyball,
    illustration: SPORT_ILLUSTRATIONS.volleyball,
    // Up to five sets.
    videoMatchData: {
      periods: { count: 5, minutes: null },
      setPieces: [],
      tagPresets: [
        { key: "good_play", colour: "success" },
        { key: "to_work_on", colour: "warning" },
        { key: "key_moment", colour: "accent" },
      ],
    },
  },
  handball: {
    key: "handball",
    name: "Handball",
    icon: { sf: "figure.handball", md: "sports_handball" },
    teamSize: 7,
    scoring: "GOALS",
    requiresOpponent: true,
    capabilities: [
      "TACTICAL_BOARD",
      "LINEUP_BUILDER",
      "LEAGUE_TABLE",
      "BRACKET_TOURNAMENT",
      "DRILL_LIBRARY",
    ],
    terminology: {
      event: "Match",
      events: "Matches",
      training: "Training",
      venue: "Court",
      score: "Goals",
      mvp: "Player of the match",
      squad: "Squad",
      position: "Position",
    },
    attributeSet: {
      version: 1,
      card: "rating_card",
      attributes: [
        rating("throwing", "Throwing", "Primary"),
        rating("passing", "Passing", "Primary"),
        rating("handling", "Ball handling", "Primary"),
        { ...rating("defending", "Defending", "Primary"), skillCategory: "tactical" },
        { ...rating("speed", "Speed", "Primary"), skillCategory: "physical" },
        {
          key: "position",
          label: "Position",
          type: "select",
          group: "Position",
          options: ["GK", "LW", "LB", "CB", "RB", "RW", "PV"],
        },
        {
          key: "hand",
          label: "Throwing hand",
          type: "select",
          group: "Position",
          options: ["Right", "Left"],
        },
      ],
    },
    card: CARD_CONFIGS.handball,
    studio: STUDIO_CONFIG.handball,
    performance: PERFORMANCE_CONFIG.handball,
    competition: COMPETITION_CONFIG.handball,
    illustration: SPORT_ILLUSTRATIONS.handball,
    // Two halves of thirty minutes; no set-piece or pressing rule yet.
    videoMatchData: {
      periods: { count: 2, minutes: 30 },
      setPieces: [],
      tagPresets: [
        { key: "good_play", colour: "success" },
        { key: "to_work_on", colour: "warning" },
        { key: "key_moment", colour: "accent" },
      ],
    },
  },
  padel: {
    key: "padel",
    name: "Padel",
    icon: { sf: "figure.racquetball", md: "sports_tennis" },
    teamSize: null,
    scoring: "SETS",
    requiresOpponent: true,
    capabilities: ["TACTICAL_BOARD", "BRACKET_TOURNAMENT", "LEAGUE_TABLE", "DRILL_LIBRARY"],
    terminology: {
      event: "Match",
      events: "Matches",
      training: "Practice",
      venue: "Court",
      score: "Sets",
      mvp: "Player of the day",
      squad: "Group",
      position: "Side",
    },
    attributeSet: {
      version: 1,
      card: "rating_card",
      attributes: [
        rating("serve", "Serve", "Strokes"),
        rating("volley", "Volley", "Strokes"),
        rating("bandeja", "Bandeja", "Strokes"),
        rating("walls", "Wall play", "Strokes"),
        rating("movement", "Movement", "Physical"),
        {
          key: "side",
          label: "Side",
          type: "select",
          group: "Profile",
          options: ["Right", "Left"],
        },
      ],
    },
    card: CARD_CONFIGS.padel,
    studio: STUDIO_CONFIG.padel,
    performance: PERFORMANCE_CONFIG.padel,
    competition: COMPETITION_CONFIG.padel,
    illustration: SPORT_ILLUSTRATIONS.padel,
  },
  athletics: {
    key: "athletics",
    name: "Athletics",
    icon: { sf: "figure.run", md: "directions_run" },
    teamSize: null,
    // Track marks are times; field events record DISTANCE / HEIGHT marks (competition/scoring.ts).
    scoring: "TIME",
    requiresOpponent: false,
    capabilities: ["ATHLETICS_TRACK", "TIME_TRIALS", "LEAGUE_TABLE", "DRILL_LIBRARY"],
    terminology: {
      event: "Meet",
      events: "Meets",
      training: "Training",
      venue: "Track",
      score: "Mark",
      mvp: "Athlete of the meet",
      squad: "Squad",
      position: "Event group",
    },
    attributeSet: {
      version: 1,
      card: "time_trial",
      attributes: [
        {
          key: "m100",
          label: "100m",
          type: "duration",
          group: "Personal bests",
          unit: "s",
          lowerIsBetter: true,
        },
        {
          key: "m200",
          label: "200m",
          type: "duration",
          group: "Personal bests",
          unit: "s",
          lowerIsBetter: true,
        },
        {
          key: "m400",
          label: "400m",
          type: "duration",
          group: "Personal bests",
          unit: "s",
          lowerIsBetter: true,
        },
        {
          key: "longJump",
          label: "Long jump",
          type: "number",
          group: "Personal bests",
          unit: "m",
          min: 0,
          max: 10,
        },
        {
          key: "highJump",
          label: "High jump",
          type: "number",
          group: "Personal bests",
          unit: "m",
          min: 0,
          max: 3,
        },
        {
          key: "eventGroup",
          label: "Event group",
          type: "select",
          group: "Profile",
          options: ["Sprints", "Middle distance", "Distance", "Jumps", "Throws", "Combined"],
        },
      ],
    },
    card: CARD_CONFIGS.athletics,
    studio: STUDIO_CONFIG.athletics,
    performance: PERFORMANCE_CONFIG.athletics,
    competition: COMPETITION_CONFIG.athletics,
    illustration: SPORT_ILLUSTRATIONS.athletics,
  },
  gymnastics: {
    key: "gymnastics",
    name: "Gymnastics",
    icon: { sf: "figure.gymnastics", md: "sports_gymnastics" },
    teamSize: null,
    scoring: "APPARATUS",
    requiresOpponent: false,
    capabilities: ["DRILL_LIBRARY"],
    terminology: {
      event: "Competition",
      events: "Competitions",
      training: "Training",
      venue: "Gym",
      score: "Score",
      mvp: "Gymnast of the meet",
      squad: "Squad",
      position: "Discipline",
    },
    attributeSet: {
      version: 1,
      card: "level",
      attributes: [
        { key: "level", label: "Level", type: "number", group: "Level", min: 1, max: 10 },
        // Skills passed per apparatus, out of the level card's `total`.
        { key: "floor", label: "Floor", type: "number", group: "Skills passed", min: 0, max: 8 },
        { key: "vault", label: "Vault", type: "number", group: "Skills passed", min: 0, max: 6 },
        { key: "bars", label: "Bars", type: "number", group: "Skills passed", min: 0, max: 7 },
        { key: "beam", label: "Beam", type: "number", group: "Skills passed", min: 0, max: 8 },
        {
          key: "discipline",
          label: "Discipline",
          type: "select",
          group: "Profile",
          options: ["Artistic", "Rhythmic", "Trampoline", "Acrobatic"],
        },
      ],
    },
    card: CARD_CONFIGS.gymnastics,
    studio: STUDIO_CONFIG.gymnastics,
    performance: PERFORMANCE_CONFIG.gymnastics,
    competition: COMPETITION_CONFIG.gymnastics,
    illustration: SPORT_ILLUSTRATIONS.gymnastics,
  },
  generic: {
    key: "generic",
    name: "Sport",
    icon: { sf: "figure.run", md: "directions_run" },
    teamSize: null,
    scoring: "POINTS",
    requiresOpponent: false,
    capabilities: [],
    terminology: {
      event: "Event",
      events: "Events",
      training: "Session",
      venue: "Venue",
      score: "Score",
      mvp: "MVP",
      squad: "Group",
      position: "Role",
    },
    attributeSet: {
      version: 1,
      card: "rating_card",
      attributes: [
        rating("skill", "Skill", "General"),
        rating("effort", "Effort", "General"),
        rating("teamwork", "Teamwork", "General"),
      ],
    },
    card: CARD_CONFIGS.generic,
    studio: STUDIO_CONFIG.generic,
    performance: PERFORMANCE_CONFIG.generic,
    competition: COMPETITION_CONFIG.generic,
    illustration: SPORT_ILLUSTRATIONS.generic,
  },
};

/** Resolves a sport; unknown keys fall back to `generic` so onboarding is never blocked on engineering. */
export function sport(key: string | null | undefined): SportConfig {
  return key && key in SPORTS ? SPORTS[key as SportKey] : SPORTS.generic;
}

export function hasCapability(key: SportKey, capability: Capability): boolean {
  return sport(key).capabilities.includes(capability);
}

/** Tenant overlay row (`tenant_sports`): enablement + label overrides; behaviour stays in code. */
export interface TenantSport {
  sportKey: SportKey;
  enabled: boolean;
  terminology?: Partial<Terminology>;
  /**
   * The academy's active subset of `sport(key).attributeSet` (keys, any order). Absent = every
   * attribute. Only new assessments honour it; historic values still render by their set version.
   */
  activeAttributeKeys?: string[];
}

/** Every relabelable term, in display order. */
export const TERMINOLOGY_KEYS: readonly (keyof Terminology)[] = [
  "event",
  "events",
  "training",
  "venue",
  "score",
  "mvp",
  "squad",
  "position",
];

/** The sports a tenant can enable — every coded sport except the `generic` fallback. */
export const REGISTRY_SPORTS: readonly SportKey[] = (Object.keys(SPORTS) as SportKey[]).filter(
  (k) => k !== "generic",
);

/** True when the tenant overlay enables `key`. A sport with no overlay row is off. */
export function isSportEnabled(key: SportKey, overlay: readonly TenantSport[]): boolean {
  return overlay.find((o) => o.sportKey === key)?.enabled ?? false;
}

/**
 * Why `key` can't be disabled, or null. A sport with athletes actively
 * enrolled stays on — disabling would orphan their teams, schedules and bills.
 */
export function checkSportDisable(key: SportKey, activeEnrollments: number): string | null {
  if (activeEnrollments > 0)
    return `${sport(key).name} has ${activeEnrollments} active enrollment${activeEnrollments === 1 ? "" : "s"} — move or end them before disabling it`;
  return null;
}

/** Longest label a term may be relabelled to. */
export const MAX_TERM_LENGTH = 32;

/**
 * Why a terminology override is invalid, or null. Only known terms, non-empty,
 * at most {@link MAX_TERM_LENGTH} characters. (An empty object clears overrides.)
 */
export function validateTerminologyOverrides(
  overrides: Readonly<Record<string, string | undefined>>,
): string | null {
  for (const [key, value] of Object.entries(overrides)) {
    if (!(TERMINOLOGY_KEYS as readonly string[]).includes(key)) return `"${key}" is not a term`;
    if (value === undefined) continue;
    const v = value.trim();
    if (!v) return `The label for "${key}" can't be empty — remove the override instead`;
    if (v.length > MAX_TERM_LENGTH)
      return `The label for "${key}" is longer than ${MAX_TERM_LENGTH} characters`;
  }
  return null;
}

/** Trims labels and drops overrides equal to the registry default (so they keep tracking it). */
export function normalizeTerminologyOverrides(
  key: SportKey,
  overrides: Readonly<Record<string, string | undefined>>,
): Partial<Terminology> {
  const base = sport(key).terminology;
  const out: Partial<Terminology> = {};
  for (const k of TERMINOLOGY_KEYS) {
    const v = overrides[k]?.trim();
    if (v && v !== base[k]) out[k] = v;
  }
  return out;
}

export function terminology(key: SportKey, overlay?: readonly TenantSport[]): Terminology {
  const override = overlay?.find((o) => o.sportKey === key)?.terminology;
  return { ...sport(key).terminology, ...override };
}

/** The sport's attributes the academy has switched on, in registry order (all when no subset). */
export function activeAttributes(
  key: SportKey,
  overlay?: readonly TenantSport[],
): readonly AttributeDef[] {
  const all = sport(key).attributeSet.attributes;
  const keys = overlay?.find((o) => o.sportKey === key)?.activeAttributeKeys;
  if (!keys) return all;
  const on = new Set(keys);
  return all.filter((a) => on.has(a.key));
}

/** Why `keys` can't be the active subset for `key`, or null. Unknown keys and an empty set are refused. */
export function validateActiveAttributeKeys(key: SportKey, keys: readonly string[]): string | null {
  const known = new Set(sport(key).attributeSet.attributes.map((a) => a.key));
  const unknown = keys.filter((k) => !known.has(k));
  if (unknown.length) return `Unknown ${sport(key).name} attribute: ${unknown.join(", ")}`;
  if (keys.length === 0) return "Keep at least one attribute switched on";
  return null;
}

/**
 * The subset to store: registry order, de-duplicated; undefined when it covers the whole set (so
 * attributes added to a later set version are on by default).
 */
export function normalizeActiveAttributeKeys(
  key: SportKey,
  keys: readonly string[],
): string[] | undefined {
  const on = new Set(keys);
  const all = sport(key).attributeSet.attributes.map((a) => a.key);
  const out = all.filter((k) => on.has(k));
  return out.length === all.length ? undefined : out;
}

/** Attribute values stored on an enrollment, keyed by `AttributeDef.key`. */
export type AttributeValues = Readonly<Record<string, number | string | boolean>>;

/**
 * Average of the rating attributes, or null when none are rated. With the academy's `overlay`,
 * only its active ratings count.
 */
export function overallRating(
  key: SportKey,
  values: AttributeValues,
  overlay?: readonly TenantSport[],
): number | null {
  const ratings = activeAttributes(key, overlay).filter((a) => a.type === "rating");
  const nums = ratings.map((a) => values[a.key]).filter((v): v is number => typeof v === "number");
  if (nums.length === 0) return null;
  return Math.round(nums.reduce((s, n) => s + n, 0) / nums.length);
}

export type Tier = "bronze" | "silver" | "gold" | "diamond";

/** The tier for an overall rating (thresholds: `CARD_TIER_THRESHOLDS` in `card-config`). */
export function ratingTier(overall: number): Tier {
  if (overall >= CARD_TIER_THRESHOLDS.elite) return "diamond";
  if (overall >= CARD_TIER_THRESHOLDS.gold) return "gold";
  if (overall >= CARD_TIER_THRESHOLDS.silver) return "silver";
  return "bronze";
}
