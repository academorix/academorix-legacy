import type { PictogramName } from "@academorix/brand/pictograms";

/*
 * The first-open opening's beat table (ACA-2835; `components/onboarding/opening.tsx`). One data
 * module, so a new table replaces this one without touching the motion: every time, size and haptic
 * the opening uses is read from here.
 *
 * The CTO's final table (29 Nov), drawn on the boards `MobileFirstOpenTimelineP1` (light) / `P2`
 * (dark), `MobileFirstOpenBeats` and `MobileFirstOpenStates`. Its times are the desktop opening's
 * clock (`@academorix/ui/opening`, `openingSchedule(10)`: cuts that quicken from 230 ms to 130 ms, a
 * 620 ms gather, the mark settling over its last 260 ms, a 1700 ms rest), rounded to the millisecond;
 * `opening-model.test.ts` holds the two together. Eleven impacts: five light, five rigid, one heavy
 * when the mark lands (CTO-approved; `apps/academorix/docs/src/internal/standards/ui.md`, "First-open opening (phone)").
 *
 * Times are milliseconds from the first cut. Sizes are points on the 390-point-wide board.
 */

/** A beat's haptic, as the boards caption it. */
export type OpeningHaptic = "none" | "light" | "rigid" | "heavy";

/** The ten sports the opening cuts through, in the order the boards show them. */
export type OpeningSport = Extract<PictogramName, `sport-${string}`>;

export interface OpeningCut {
  /** When this sport's pictogram is cut to. */
  at: number;
  sport: OpeningSport;
  haptic: OpeningHaptic;
}

export interface OpeningBeat {
  at: number;
  haptic: OpeningHaptic;
}

export interface OpeningBeatTable {
  /** Ten cuts, each on its own beat. */
  cuts: readonly OpeningCut[];
  /** The ten pictograms stand on the ring and start gathering. */
  gather: OpeningBeat;
  /** The mark has landed. */
  landing: OpeningBeat;
  /** The opening hands over to welcome page 1. */
  handoff: OpeningBeat;
  /** Reduce Motion: how long the final frame (the mark, still) shows before page 1. */
  stillMs: number;
  /** The centre box the cuts and the mark fill (the launch screen's 120 pt symbol). */
  box: number;
  /** The ring's radius when it forms, and its pictograms' size. */
  ringRadius: number;
  ringSize: number;
  /** The pictograms' stroke on their 24 grid, at every size (the boards draw 1.875). */
  stroke: number;
}

export const OPENING_BEATS: OpeningBeatTable = {
  cuts: [
    { at: 0, sport: "sport-football", haptic: "light" },
    { at: 230, sport: "sport-swimming", haptic: "light" },
    { at: 449, sport: "sport-basketball", haptic: "light" },
    { at: 657, sport: "sport-martial-arts", haptic: "light" },
    { at: 853, sport: "sport-tennis", haptic: "light" },
    { at: 1039, sport: "sport-gymnastics", haptic: "rigid" },
    { at: 1213, sport: "sport-athletics", haptic: "rigid" },
    { at: 1377, sport: "sport-volleyball", haptic: "rigid" },
    { at: 1529, sport: "sport-handball", haptic: "rigid" },
    { at: 1670, sport: "sport-padel", haptic: "rigid" },
  ],
  gather: { at: 1800, haptic: "none" },
  landing: { at: 2420, haptic: "heavy" },
  handoff: { at: 4120, haptic: "none" },
  stillMs: 1500,
  box: 120,
  ringRadius: 128,
  ringSize: 32,
  stroke: 1.875,
};
