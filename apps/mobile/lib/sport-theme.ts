import { PICTOGRAMS, type PictogramName } from "@academorix/brand/pictograms";
import type { SportPatternKey } from "@academorix/brand/sport-patterns";
import { sport, terminology, type Terminology, type TenantSport } from "@academorix/domain";

type PictoName = Exclude<PictogramName, "symbol">;

/**
 * Sport theming for the family and athlete apps: the surface pattern, pictogram, wording and
 * empty-state copy for one sport — all read from the registry (`SportConfig.card`,
 * `terminology()`), never from a branch on the sport's name. Brand colours never change with
 * the sport: only pattern, pictogram and words do.
 */
export interface SportTheme {
  sportKey: string;
  name: string;
  pattern: SportPatternKey;
  pictogram: PictoName;
  terms: Terminology;
  empty: {
    schedule: { title: string; description: string };
    progress: { title: string; description: string };
    card: { title: string; description: string };
  };
}

function lower(s: string): string {
  return s.toLocaleLowerCase();
}

/** A brand pictogram for a `SportConfig.card.pictogram` name (unknown → `sport-other`). */
export function pictogramOf(name: string): PictoName {
  return name in PICTOGRAMS && name !== "symbol" ? (name as PictoName) : "sport-other";
}

export function sportTheme(
  sportKey: string | null | undefined,
  overlay?: readonly TenantSport[],
): SportTheme {
  const cfg = sport(sportKey);
  const terms = terminology(cfg.key, overlay);
  return {
    sportKey: cfg.key,
    name: cfg.name,
    pattern: cfg.card.pattern,
    pictogram: pictogramOf(cfg.card.pictogram),
    terms,
    empty: {
      schedule: {
        title: `No ${lower(terms.events)} or ${lower(terms.training)} coming up`,
        description: `When the coach books the next ${lower(terms.training)} or ${lower(terms.event)}, it shows here.`,
      },
      progress: {
        title: `No ${lower(cfg.name)} card yet`,
        description: `The card fills in after the coach's first assessment at ${lower(terms.training)}.`,
      },
      card: {
        title: "Not assessed yet",
        description: `Your coach adds ratings after a ${lower(terms.training)} — check back after the next one.`,
      },
    },
  };
}

/** The sport a child's screens take their theme from: the first active enrollment's sport. */
export function primarySportKey(enrollments: readonly { sportKey: string }[]): string | null {
  return enrollments[0]?.sportKey ?? null;
}
