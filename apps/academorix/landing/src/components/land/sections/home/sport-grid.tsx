import { SPORTS, sport, type SportConfig } from "@academorix/domain";

import { fill } from "@/src/constants/marketing/copy.constant";
import type { SportGridSection } from "@/src/constants/marketing/content";
import { sportVisual } from "@/src/functions/marketing/sport-cards.function";
import { siteTerminology } from "@/src/functions/marketing/sport-terms.function";

import { More, Picto, Section } from "#components/land/kit/base";
import type { SectionProps } from "../types";

/** The fallback profile the registry uses for any sport not coded yet. */
const FALLBACK = sport(null);

/** Every coded sport in registry order, then the universal profile. */
const SPORT_LIST: readonly SportConfig[] = [
  ...Object.values(SPORTS).filter((s) => s.key !== FALLBACK.key),
  FALLBACK,
];

type Programme = "team" | "aquatic" | "individual" | "combat" | "community";

/**
 * The brand's sport family, derived from the sport's shape (squad size and capabilities), never
 * its name, so a new sport lands in the right family by itself.
 */
function programmeOf(s: SportConfig): Programme {
  if (s.teamSize !== null && s.teamSize > 1) return "team";
  if (s.capabilities.includes("BELT_PROGRESSION")) return "combat";
  if (s.capabilities.includes("TIME_TRIALS")) return "aquatic";
  if (s.capabilities.length === 0) return "community";
  return "individual";
}

/**
 * `sportGrid` — every sport in the registry, drawn from its own config: its family, the words it
 * uses for a fixture, a venue and a group, and how progress is tracked. No sport is special-cased;
 * names come from the sport pages, labels from `siteSettings.labels.sportsGrid`.
 */
export function SportGrid({ section, site }: SectionProps<SportGridSection>) {
  const t = site.settings.labels.sportsGrid;
  return (
    <Section section={section}>
      <ul className="ld-fgrid">
        {SPORT_LIST.map((s) => {
          const fallback = s.key === FALLBACK.key;
          const words = siteTerminology(s.key, site.locale);
          const card = s.attributeSet.card;
          const progress =
            card === "rating_card"
              ? t.ratingCard
              : card === "time_trial"
                ? t.timeTrials
                : t.beltGrading;
          return (
            <li key={s.key} className="ld-feat">
              <span className="flex w-full items-start justify-between gap-3">
                <Picto pictogram={sportVisual(fallback ? "generic" : s.key).pictogram} size="sm" />
                <span className="ld-chip">{t.programmes[programmeOf(s)]}</span>
              </span>
              <h3 className="ld-h3">
                {fallback ? t.yourSport : (site.sportNames[s.key] ?? s.name)}
              </h3>
              <dl className="grid w-full grid-cols-2 gap-x-4 gap-y-2 text-sm">
                <div>
                  <dt className="text-muted">{t.fixture}</dt>
                  <dd className="font-semibold">{words.event}</dd>
                </div>
                <div>
                  <dt className="text-muted">{t.where}</dt>
                  <dd className="font-semibold">{words.venue}</dd>
                </div>
                <div>
                  <dt className="text-muted">{t.group}</dt>
                  <dd className="font-semibold">{words.squad}</dd>
                </div>
                <div>
                  <dt className="text-muted">{t.progress}</dt>
                  <dd className="font-semibold">{progress}</dd>
                </div>
              </dl>
              <p className="ld-small mt-auto">
                {fallback
                  ? t.fallbackNote
                  : fill(t.trackedAttributes, {
                      count: s.attributeSet.attributes.length,
                      score: words.score.toLowerCase(),
                    })}
              </p>
            </li>
          );
        })}
      </ul>
      {section.link ? (
        <More className="mt-8" href={section.link.href}>
          {section.link.label}
        </More>
      ) : null}
    </Section>
  );
}
