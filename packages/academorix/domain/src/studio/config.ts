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
  volleyball: {
    mode: "field",
    surfaces: ["volleyball"],
    setPieces: [
      { key: "serve", label: "Serve" },
      { key: "reception", label: "Serve reception" },
      { key: "free_ball", label: "Free ball" },
    ],
    equipment: ["cone", "disc", "ball"],
    maxBench: 6,
  },
  handball: {
    mode: "field",
    surfaces: ["handball"],
    setPieces: [
      { key: "throw_off", label: "Throw-off" },
      { key: "free_throw", label: "Free throw (9 m)" },
      { key: "seven_metre", label: "7-metre throw" },
      { key: "throw_in", label: "Throw-in" },
    ],
    equipment: FIELD_EQUIPMENT,
    maxBench: 9,
  },
  padel: {
    mode: "field",
    surfaces: ["padel"],
    setPieces: [
      { key: "serve_right", label: "Serve (right side)" },
      { key: "serve_left", label: "Serve (left side)" },
      { key: "return", label: "Return" },
    ],
    equipment: ["cone", "disc", "ball"],
    maxBench: null,
  },
  swimming: { mode: "sets", surfaces: [], setPieces: [], equipment: [], maxBench: null },
  karate: { mode: "sequence", surfaces: [], setPieces: [], equipment: [], maxBench: null },
  athletics: { mode: "sets", surfaces: [], setPieces: [], equipment: [], maxBench: null },
  gymnastics: { mode: "sequence", surfaces: [], setPieces: [], equipment: [], maxBench: null },
  generic: {
    mode: "field",
    surfaces: ["generic-field", "handball", "volleyball", "futsal", "basketball-full"],
    setPieces: [],
    equipment: FIELD_EQUIPMENT,
    maxBench: null,
  },
} as const satisfies Record<string, StudioConfig>;
