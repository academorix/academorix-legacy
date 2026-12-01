import type { CompetitionFormat, SportKey, SurfaceId, TieBreaker } from "@academorix/domain";
import { SURFACES, sport } from "@academorix/domain";

import type { useT } from "@/components/i18n/i18n";

/*
 * Words for the registry's codes, in the reader's language. The registry keeps one English
 * sentence per code (it is shared with the server); every console screen reads it through here
 * so an Arabic or Russian page is not English in the middle. A code with no entry still shows
 * the registry's own words, never the raw code.
 */

type T = ReturnType<typeof useT>;

/** A sport's name; the registry's own name when the language has none. */
export const sportLabel = (t: T, key: SportKey) =>
  t.dynamic(`console.signup.sport.${key}`, sport(key).name);

export const formatLabel = (t: T, f: CompetitionFormat, fallback: string) =>
  t.dynamic(`console.competition.format.${f}`, fallback);

export const tieBreakerLabel = (t: T, b: TieBreaker, fallback: string) =>
  t.dynamic(`console.competition.tieBreaker.${b}`, fallback);

/** "Goals" / "Points" (the scorer column of a sport) by its lower-cased registry word. */
export const scorerLabel = (t: T, word: string) =>
  t.dynamic(`console.competition.scorer.${word.toLowerCase()}`, word);

/** How a knockout is decided; the registry words are sentences, so they are keyed by a short id. */
const DECIDER_KEY: Readonly<Record<string, string>> = {
  Penalties: "penalties",
  "7-metre throws": "sevenMetre",
  "Hantei (judges' decision)": "hantei",
  Decider: "decider",
};

export const deciderLabel = (t: T, word: string) =>
  DECIDER_KEY[word] ? t.dynamic(`console.competition.decider.${DECIDER_KEY[word]}`, word) : word;

/** A Studio surface ("Half pitch", "Padel court"); an id outside the registry reads as given. */
export const surfaceLabel = (t: T, id: string) =>
  t.dynamic(
    `console.sportsSettings.rules.surface.${id}`,
    id in SURFACES ? SURFACES[id as SurfaceId].label : id,
  );

/** A table column's abbreviation ("GF", "PA", "Pts"); an empty one stays empty. */
export const scoreColumnLabel = (t: T, abbreviation: string) =>
  abbreviation ? t.dynamic(`console.competition.scoreColumn.${abbreviation}`, abbreviation) : "";
