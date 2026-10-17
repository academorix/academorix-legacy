/**
 * What Coach Studio offers per sport — read through `sport(key).studio`, never by
 * branching on a sport's name. `mode` picks the editor: a field board, a swim set
 * builder, or a technique sequence.
 */
import type { EquipmentKind } from "./schema";
import type { SurfaceId } from "./surfaces";
import { BASKETBALL_EVENT_MAP, FOOTBALL_EVENT_MAP, TENNIS_EVENT_MAP } from "./event-map";
import type { EventMapConfig } from "./event-map";

export interface SetPieceKind {
  key: string;
  label: string;
}

export interface StudioConfig {
  mode: "field" | "sets" | "sequence";
  /** Surfaces in picker order; the first is the default. Empty for non-field modes. */
  surfaces: readonly SurfaceId[];
  setPieces: readonly SetPieceKind[];
  /** Equipment palette, in order. */
  equipment: readonly EquipmentKind[];
  /** Bench size on match day (null = no limit). */
  maxBench: number | null;
  /** Shot & event map (kinds, targets, zones); absent = the sport has no event map. */
  eventMap?: EventMapConfig;
}

const FIELD_EQUIPMENT: readonly EquipmentKind[] = [
  "cone",
  "disc",
  "pole",
  "mannequin",
  "mini_goal",
  "goal",
  "ladder",
  "hurdle",
  "ball",
];

export const STUDIO_CONFIG = {
  football: {
    mode: "field",
    surfaces: [
      "football-11",
      "football-11-half",
      "football-11-third",
      "football-9",
      "football-7",
      "football-5",
      "futsal",
    ],
    setPieces: [
      { key: "corner_left", label: "Corner (left)" },
      { key: "corner_right", label: "Corner (right)" },
      { key: "free_kick", label: "Direct free kick" },
      { key: "penalty", label: "Penalty" },
      { key: "throw_in", label: "Long throw-in" },
      { key: "kick_off", label: "Kick-off" },
    ],
    equipment: FIELD_EQUIPMENT,
    maxBench: 9,
    eventMap: FOOTBALL_EVENT_MAP,
  },
  basketball: {
    mode: "field",
    surfaces: ["basketball-full", "basketball-half"],
    setPieces: [
      { key: "blob", label: "Baseline inbound (BLOB)" },
      { key: "slob", label: "Sideline inbound (SLOB)" },
      { key: "jump_ball", label: "Jump ball" },
      { key: "free_throw", label: "Free throw" },
    ],
    equipment: ["cone", "disc", "mannequin", "ball"],
    maxBench: 7,
    eventMap: BASKETBALL_EVENT_MAP,
  },
  tennis: {
    mode: "field",
    surfaces: ["tennis"],
    setPieces: [
      { key: "serve_deuce", label: "Serve (deuce side)" },
      { key: "serve_ad", label: "Serve (ad side)" },
      { key: "return", label: "Return" },
    ],
    equipment: ["cone", "disc", "ball", "ladder"],
    maxBench: null,
    eventMap: TENNIS_EVENT_MAP,
  },
  swimming: { mode: "sets", surfaces: [], setPieces: [], equipment: [], maxBench: null },
  karate: { mode: "sequence", surfaces: [], setPieces: [], equipment: [], maxBench: null },
  generic: {
    mode: "field",
    // Handball, volleyball and futsal live here until they get their own registry entries.
    surfaces: ["generic-field", "handball", "volleyball", "futsal", "basketball-full"],
    setPieces: [],
    equipment: FIELD_EQUIPMENT,
    maxBench: null,
  },
} as const satisfies Record<string, StudioConfig>;
