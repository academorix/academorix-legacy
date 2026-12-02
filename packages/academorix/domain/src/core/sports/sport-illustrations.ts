/**
 * Which brand illustration stands for a sport and for the place it is played. The names are
 * drawings in `@academorix/brand/illustrations` (`ILLUSTRATION_ART`); this package does not depend
 * on the brand, so `apps/academorix/mobile/src/functions/__tests__/sport-illustrations.test.ts` checks every name exists there.
 * A screen reads them through `sport(key).illustration`, never by comparing a sport key.
 */
import type { SportKey } from "./sports";
import type { FormatKey } from "../studio/surfaces";

export type SportIllustrationName =
  | "sports"
  | "sport-football"
  | "sport-futsal"
  | "sport-basketball"
  | "sport-tennis"
  | "sport-padel"
  | "sport-volleyball"
  | "sport-handball"
  | "sport-swimming"
  | "sport-athletics"
  | "sport-karate"
  | "sport-gymnastics";

export type SurfaceIllustrationName =
  | "surface-pitch"
  | "surface-court"
  | "surface-pool"
  | "surface-track"
  | "surface-apparatus";

export interface SportIllustration {
  /** The sport's own object (a ball, a racket, a belt). */
  sport: SportIllustrationName;
  /** Where it is played; null when the set has no drawing of that place. */
  surface: SurfaceIllustrationName | null;
  /** A format with its own object (futsal under football); other formats use `sport`. */
  formats?: Partial<Record<FormatKey, SportIllustrationName>>;
}

export const SPORT_ILLUSTRATIONS: Readonly<Record<SportKey, SportIllustration>> = {
  football: {
    sport: "sport-football",
    surface: "surface-pitch",
    formats: { futsal: "sport-futsal" },
  },
  swimming: { sport: "sport-swimming", surface: "surface-pool" },
  tennis: { sport: "sport-tennis", surface: "surface-court" },
  basketball: { sport: "sport-basketball", surface: "surface-court" },
  karate: { sport: "sport-karate", surface: null },
  volleyball: { sport: "sport-volleyball", surface: "surface-court" },
  handball: { sport: "sport-handball", surface: "surface-court" },
  padel: { sport: "sport-padel", surface: "surface-court" },
  athletics: { sport: "sport-athletics", surface: "surface-track" },
  gymnastics: { sport: "sport-gymnastics", surface: "surface-apparatus" },
  generic: { sport: "sports", surface: null },
};

/** The drawing for a sport, or for one of its formats when that format has its own. */
export function sportIllustrationName(
  illustration: SportIllustration,
  format?: FormatKey | null,
): SportIllustrationName {
  return (format && illustration.formats?.[format]) || illustration.sport;
}
