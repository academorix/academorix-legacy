import type { SportConfig } from "@academorix/domain";
import { cn } from "@heroui/styles";

import type { Locale } from "@/lib/i18n/locale";
import { fill } from "@/lib/marketing/copy";
import type { UiLabels } from "@/lib/marketing/content";
import { sportName, sportTerms } from "@/lib/marketing/sport-terms";

import {
  FALLBACK_SPORT,
  PROGRAMME_SOLID,
  PROGRAMME_TAG,
  REGISTRY_SPORTS,
  programmeOf,
} from "./programmes";

type Labels = UiLabels["sportsGrid"];
type CardKinds = UiLabels["switcher"]["cardKinds"];

function cardLabel(card: SportConfig["attributeSet"]["card"], t: Labels, kinds: CardKinds): string {
  switch (card) {
    case "rating_card":
      return t.ratingCard;
    case "time_trial":
      return t.timeTrials;
    case "belt":
      return t.beltGrading;
    case "level":
      return kinds.level;
  }
}

export function ProgrammeTag({
  sport,
  labels,
  className,
}: {
  sport: SportConfig;
  labels: Labels;
  className?: string;
}) {
  const p = programmeOf(sport);
  return (
    <span
      className={cn(
        "type-label inline-flex items-center gap-1.5 rounded-full px-2 py-1 leading-none",
        PROGRAMME_TAG[p],
        className,
      )}
    >
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {labels.programmes[p]}
    </span>
  );
}

function SportTile({
  sport,
  labels: t,
  cardKinds,
  name,
  locale,
}: {
  sport: SportConfig;
  labels: Labels;
  cardKinds: CardKinds;
  name: string;
  locale: Locale;
}) {
  const fallback = sport.key === FALLBACK_SPORT.key;
  const words = sportTerms(sport.key, locale);
  const p = programmeOf(sport);
  return (
    <li className="relative flex flex-col gap-4 overflow-hidden rounded-[6px] bg-surface p-5 ps-6 shadow-(--surface-shadow)">
      {/* 4px programme tab — solid in both themes */}
      <span aria-hidden className={cn("absolute inset-y-0 start-0 w-1", PROGRAMME_SOLID[p])} />
      <div className="flex items-start justify-between gap-3">
        <h3 className="type-title italic">{fallback ? t.yourSport : name}</h3>
        <ProgrammeTag labels={t} sport={sport} />
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        <div>
          <dt className="type-caption text-muted">{t.fixture}</dt>
          <dd className="font-semibold">{words.event}</dd>
        </div>
        <div>
          <dt className="type-caption text-muted">{t.where}</dt>
          <dd className="font-semibold">{words.venue}</dd>
        </div>
        <div>
          <dt className="type-caption text-muted">{t.group}</dt>
          <dd className="font-semibold">{words.squad}</dd>
        </div>
        <div>
          <dt className="type-caption text-muted">{t.progress}</dt>
          <dd className="font-semibold">{cardLabel(sport.attributeSet.card, t, cardKinds)}</dd>
        </div>
      </dl>
      <p className="mt-auto text-sm text-muted">
        {fallback
          ? t.fallbackNote
          : fill(
              t.trackedAttributes,
              {
                count: sport.attributeSet.attributes.length,
                score: words.score.toLocaleLowerCase(locale),
              },
              locale,
            )}
      </p>
    </li>
  );
}

/**
 * Every sport in the registry, rendered from its own config — no sport is special-cased. Labels
 * come from `siteSettings.labels.sportsGrid`, names from the sport documents (else the shared
 * catalog's name in the locale); sport words are the registry's, in the locale (`sport-terms`).
 */
export function SportGrid({
  labels,
  cardKinds,
  sportNames,
  locale,
}: {
  labels: Labels;
  cardKinds: CardKinds;
  sportNames: Readonly<Record<string, string>>;
  locale: Locale;
}) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {REGISTRY_SPORTS.map((s) => (
        <SportTile
          key={s.key}
          cardKinds={cardKinds}
          labels={labels}
          locale={locale}
          name={sportNames[s.key] ?? sportName(s.key, locale)}
          sport={s}
        />
      ))}
    </ul>
  );
}
