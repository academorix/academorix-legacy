/**
 * Where the parts of the Marketing hero's reach stage sit (ACA-2940, board LandHeroMktADark /
 * Light: hero A, "One yes, every channel"), and the lines that run from the composer. Pure data and
 * one pure function, so `scripts/marketing-reach.test.mjs` reads them without React.
 *
 * Coordinates are the board's: a 712 x 600 stage, x from the reading start (the stage mirrors in
 * right to left, the lines with it), y from the top, in CSS pixels.
 */
import type { GrowReachKind } from "@/src/constants/marketing/content";

/** The stage's size on the board. */
export const REACH_STAGE = { width: 712, height: 600 } as const;

/** A part of the stage: a channel tile, a record, an outcome, the composer or a "no" chip. */
export type ReachPart =
  | "push"
  | "email"
  | "sms"
  | "inApp"
  | "consent"
  | "unsubscribe"
  | "site"
  | "results"
  | "composer"
  | "leftOut"
  | "child";

/** A part's place: its start edge, its top and (for a card) its width. */
export interface ReachBox {
  x: number;
  y: number;
  w?: number;
}

/** Every part's place on the board (LandHeroMktADark, `stage_a`). */
export const REACH_BOXES: Readonly<Record<ReachPart, ReachBox>> = {
  push: { x: 0, y: 0, w: 200 },
  email: { x: 256, y: 0, w: 200 },
  sms: { x: 512, y: 0, w: 200 },
  inApp: { x: 0, y: 232, w: 200 },
  consent: { x: 512, y: 172, w: 200 },
  unsubscribe: { x: 0, y: 452, w: 200 },
  site: { x: 256, y: 470, w: 200 },
  results: { x: 512, y: 438, w: 200 },
  composer: { x: 216, y: 164, w: 280 },
  leftOut: { x: 0, y: 376 },
  child: { x: 520, y: 396 },
};

/**
 * What a send line ends on: a channel a campaign is sent on today, or what the campaign brought in
 * (the academy website and the results). Never a record (consent, unsubscribe), never a channel
 * that is Coming.
 */
export type ReachTarget = GrowReachKind | "site" | "results";

/** Where every send line starts: under the composer, out of its edges. */
export const REACH_ORIGIN = { x: 356, y: 300 } as const;

/** The send lines, each with its end on the board, in the order their pulses run. */
export const REACH_LINES: readonly { to: ReachTarget; x: number; y: number }[] = [
  { to: "push", x: 200, y: 132 },
  { to: "email", x: 356, y: 134 },
  { to: "sms", x: 560, y: 154 },
  { to: "inApp", x: 200, y: 294 },
  { to: "site", x: 356, y: 470 },
  { to: "results", x: 580, y: 438 },
];

/**
 * The "no" lines: dashed, ending short of a chip, never on a channel (the people left out, with a
 * cross; the under-18 rule).
 */
export const REACH_OFF_LINES: readonly {
  to: "leftOut" | "child";
  x: number;
  y: number;
  len: number;
  cross: boolean;
}[] = [
  { to: "leftOut", x: 112, y: 389, len: 104, cross: true },
  { to: "child", x: 496, y: 409, len: 24, cross: false },
];

/** A line's length and angle (degrees, clockwise from the reading direction) from the origin. */
export function lineOf(end: { x: number; y: number }): { len: number; angle: number } {
  const dx = end.x - REACH_ORIGIN.x;
  const dy = end.y - REACH_ORIGIN.y;
  return {
    len: Math.round(Math.hypot(dx, dy) * 100) / 100,
    angle: Math.round(((Math.atan2(dy, dx) * 180) / Math.PI) * 100) / 100,
  };
}

/** The gap between two pulses starting, in milliseconds: one pulse per line, once, on load. */
export const REACH_PULSE_STAGGER_MS = 90;
