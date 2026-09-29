import type { SportConfig } from "@academorix/domain";
import { cn } from "@heroui/styles";

import { fill } from "@/lib/marketing/copy";
import type { UiLabels } from "@/lib/marketing/content";

import {
  FALLBACK_SPORT,
  PROGRAMME_SOLID,
  PROGRAMME_TAG,
  REGISTRY_SPORTS,
  programmeOf,
} from "./programmes";

type Labels = UiLabels["sportsGrid"];

function cardLabel(card: SportConfig["attributeSet"]["card"], t: Labels): string {
  return card === "rating_card"
    ? t.ratingCard
    : card === "time_trial"
      ? t.timeTrials
      : t.beltGrading;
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
  name,
}: {
  sport: SportConfig;
  labels: Labels;
  name: string;
}) {
  const fallback = sport.key === FALLBACK_SPORT.key;
  const words = sport.terminology;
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
          <dd className="font-semibold">{cardLabel(sport.attributeSet.card, t)}</dd>
        </div>
      </dl>
      <p className="mt-auto text-sm text-muted">
        {fallback
          ? t.fallbackNote
          : fill(t.trackedAttributes, {
              count: sport.attributeSet.attributes.length,
              score: words.score.toLowerCase(),
            })}
      </p>
    </li>
  );
}

/**
 * Every sport in the registry, rendered from its own config — no sport is special-cased. Labels
 * come from `siteSettings.labels.sportsGrid`, names from the sport documents (registry name as
 * a fallback); terminology is the registry's.
 */
export function SportGrid({
  labels,
  sportNames,
}: {
  labels: Labels;
  sportNames: Readonly<Record<string, string>>;
}) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {REGISTRY_SPORTS.map((s) => (
        <SportTile key={s.key} labels={labels} name={sportNames[s.key] ?? s.name} sport={s} />
      ))}
    </ul>
  );
}
