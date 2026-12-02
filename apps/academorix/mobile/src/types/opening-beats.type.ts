import type { PictogramName } from "@academorix/brand/pictograms";

/*
 * The shape of the first-open opening's beat table (ACA-2835). The table itself is
 * `constants/opening-beats.constant.ts`; `functions/opening-model.function.ts` reads it.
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
