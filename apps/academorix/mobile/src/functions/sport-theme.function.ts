import { PICTOGRAMS, type PictogramName } from "@academorix/brand/pictograms";
import type { SportPatternKey } from "@academorix/brand/sport-patterns";
import { sport, terminology, type Terminology, type TenantSport } from "@academorix/domain";

import { sportNameOf, termsOf } from "./domain-labels.function";
import type { T } from "../types/message.type";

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
  t: T,
  sportKey: string | null | undefined,
  overlay?: readonly TenantSport[],
): SportTheme {
  const cfg = sport(sportKey);
  const terms = termsOf(t, cfg.key, terminology(cfg.key, overlay));
  const name = sportNameOf(t, cfg.key);
  return {
    sportKey: cfg.key,
    name,
    pattern: cfg.card.pattern,
    pictogram: pictogramOf(cfg.card.pictogram),
    terms,
    empty: {
      schedule: {
        title: t("mobile.labels.sport.schedule.title", {
          events: lower(terms.events),
          training: lower(terms.training),
        }),
        description: t("mobile.labels.sport.schedule.description", {
          training: lower(terms.training),
          event: lower(terms.event),
        }),
      },
      progress: {
        title: t("mobile.labels.sport.progress.title", { sport: lower(name) }),
        description: t("mobile.labels.sport.progress.description", {
          training: lower(terms.training),
        }),
      },
      card: {
        title: t("mobile.labels.sport.card.title"),
        description: t("mobile.labels.sport.card.description", { training: lower(terms.training) }),
      },
    },
  };
}

/** The sport a child's screens take their theme from: the first active enrollment's sport. */
export function primarySportKey(enrollments: readonly { sportKey: string }[]): string | null {
  return enrollments[0]?.sportKey ?? null;
}
