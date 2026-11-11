/**
 * Which brand illustration stands for a sport. The names are
 * drawings in `@academorix/brand/illustrations` (`ILLUSTRATION_ART`); this package does not depend
 * on the brand, so `apps/mobile/lib/sport-illustrations.test.ts` checks every name exists there.
 * A screen reads them through `sport(key).illustration`, never by comparing a sport key.
 */
import type { SportKey } from "./sports";
import type { FormatKey } from "./studio/surfaces";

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

export interface SportIllustration {
  /** The sport's own object (a ball, a racket, a belt). */
  sport: SportIllustrationName;
  /** A format with its own object (futsal under football); other formats use `sport`. */
  formats?: Partial<Record<FormatKey, SportIllustrationName>>;
}

export const SPORT_ILLUSTRATIONS: Readonly<Record<SportKey, SportIllustration>> = {
  football: {
    sport: "sport-football",
    formats: { futsal: "sport-futsal" },
  },
  swimming: { sport: "sport-swimming" },
  tennis: { sport: "sport-tennis" },
  basketball: { sport: "sport-basketball" },
  karate: { sport: "sport-karate" },
  volleyball: { sport: "sport-volleyball" },
  handball: { sport: "sport-handball" },
  padel: { sport: "sport-padel" },
  athletics: { sport: "sport-athletics" },
  gymnastics: { sport: "sport-gymnastics" },
  generic: { sport: "sports" },
};

/** The drawing for a sport, or for one of its formats when that format has its own. */
export function sportIllustrationName(
  illustration: SportIllustration,
  format?: FormatKey | null,
): SportIllustrationName {
  return (format && illustration.formats?.[format]) || illustration.sport;
}
